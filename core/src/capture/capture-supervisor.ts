import { spawn, type ChildProcess } from "node:child_process";
import type { NewEvent, StatusResponse } from "@timefold/contracts";
import type { Logger } from "pino";
import { parseCaptureLine } from "./capture-line-parser.js";
import { LineSplitter } from "./line-splitter.js";
import type { CaptureCommand } from "./resolve-capture-path.js";

/** Give up after this many crashes inside the window: the binary is broken, not unlucky. */
const MAX_RESTARTS_IN_WINDOW = 5;
const RESTART_WINDOW_MS = 60_000;
const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;
/** How long capture gets to exit after its stdin closes before it is killed. */
const STOP_GRACE_MS = 3_000;
/** Enough for {"v":1,"type":"text_snapshot","ts":... and no text. */
const LINE_START_CHARS = 60;

export interface CaptureSupervisorOptions {
  capture: CaptureCommand;
  logger: Logger;
  /**
   * Called synchronously, in order, for every valid event from capture and for
   * the capture_started / capture_stopped events the supervisor writes itself.
   */
  onEvent: (event: NewEvent) => void;
}

/**
 * Owns the capture child process: spawns it, reads its stdout, restarts it when
 * it dies, and stops it on shutdown.
 */
export class CaptureSupervisor {
  readonly #options: CaptureSupervisorOptions;
  readonly #log: Logger;
  #child: ChildProcess | null = null;
  #restartCount = 0;
  #recentCrashes: number[] = [];
  #lastEventAt: number | null = null;
  #restartTimer: NodeJS.Timeout | null = null;
  #stopping = false;

  constructor(options: CaptureSupervisorOptions) {
    this.#options = options;
    this.#log = options.logger.child({ module: "capture-supervisor" });
  }

  status(): Omit<StatusResponse, "textReadingPaused"> {
    const pid = this.#child?.pid;
    return {
      captureRunning: this.#child !== null && pid !== undefined,
      capturePid: pid ?? null,
      restartCount: this.#restartCount,
      lastEventAt: this.#lastEventAt,
    };
  }

  start(): void {
    const { command, args } = this.#options.capture;
    this.#log.info({ command, args }, "starting capture");

    const child = spawn(command, args, {
      // stdin is a pipe we never write to. Closing it is how stop() asks capture
      // to exit cleanly, and if core dies the OS closes it anyway. (On Windows,
      // libuv also puts capture in a kill-on-close job object, so a hard-killed
      // core takes capture down instantly. See docs/adr/0005.)
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.#child = child;

    const splitter = new LineSplitter();
    // Flowing mode: Node reads the pipe as fast as data arrives, so capture can
    // never block on a full pipe buffer. The handler runs synchronously, and a
    // SQLite insert takes microseconds, so reading is never held back in
    // practice. If inserts ever get slow, a queue goes between here and onEvent.
    child.stdout.on("data", (chunk: Buffer) => {
      const { lines, droppedBytes } = splitter.push(chunk);
      if (droppedBytes > 0) {
        this.#log.warn({ droppedBytes }, "discarded over-long line from capture");
      }
      for (const line of lines) this.#handleLine(line);
    });
    child.stdout.on("end", () => {
      const rest = splitter.end();
      if (rest !== null) this.#log.warn({ line: lineStart(rest) }, "capture exited mid-line");
    });

    // Capture's stderr carries its warnings and tracebacks. Forward them into
    // core's log so one file tells the whole story.
    const stderrSplitter = new LineSplitter();
    child.stderr.on("data", (chunk: Buffer) => {
      for (const line of stderrSplitter.push(chunk).lines) {
        if (line.trim() !== "") this.#log.warn({ stderr: truncate(line) }, "capture stderr");
      }
    });

    // Bracket every run in the event log, so the duration query can end the
    // open session the moment capture stops, whether it stopped cleanly or not
    // (acceptance: "kill capture mid-session: the session ends there").
    let spawnedPid: number | null = null;
    child.on("spawn", () => {
      if (child.pid === undefined) return;
      spawnedPid = child.pid;
      this.#options.onEvent({ type: "capture_started", ts: Date.now(), pid: child.pid });
    });

    let settled = false;
    const onGone = (reason: string): void => {
      if (settled) return;
      settled = true;
      if (this.#child === child) this.#child = null;
      if (spawnedPid !== null) {
        this.#options.onEvent({ type: "capture_stopped", ts: Date.now(), pid: spawnedPid });
      }
      this.#handleExit(reason);
    };
    // 'error' covers spawn failure (e.g. missing exe), where no exit happens.
    child.on("error", (error) => {
      onGone(`error: ${error.message}`);
    });
    // 'close', not 'exit': it fires after stdout has been fully read, so every
    // event capture printed is handed on before its capture_stopped.
    child.on("close", (code, signal) => {
      onGone(`exit code=${String(code)} signal=${String(signal)}`);
    });
  }

  /**
   * Graceful stop: close capture's stdin (its shutdown signal), wait, then kill.
   * On Windows, kill() is TerminateProcess, with no chance to clean up, so it is
   * only the fallback.
   */
  async stop(): Promise<void> {
    this.#stopping = true;
    if (this.#restartTimer !== null) clearTimeout(this.#restartTimer);
    const child = this.#child;
    if (child === null) return;

    const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
    child.stdin?.end();
    const timedOut = await Promise.race([
      exited.then(() => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(true), STOP_GRACE_MS)),
    ]);
    if (timedOut) {
      this.#log.warn("capture did not exit after stdin closed; killing it");
      child.kill();
      await exited;
    }
  }

  #handleLine(line: string): void {
    const parsed = parseCaptureLine(line);
    switch (parsed.kind) {
      case "blank":
        return;
      case "rejected":
        this.#log.warn({ reason: parsed.reason, line: lineStart(line) }, "rejected capture line");
        return;
      case "event":
        this.#lastEventAt = Date.now();
        this.#options.onEvent(parsed.event);
        return;
    }
  }

  #handleExit(reason: string): void {
    if (this.#stopping) {
      this.#log.info({ reason }, "capture stopped");
      return;
    }

    const now = Date.now();
    this.#recentCrashes = [...this.#recentCrashes, now].filter(
      (at) => now - at < RESTART_WINDOW_MS,
    );
    if (this.#recentCrashes.length > MAX_RESTARTS_IN_WINDOW) {
      this.#log.error(
        { reason, crashes: this.#recentCrashes.length, windowMs: RESTART_WINDOW_MS },
        "capture keeps crashing; giving up until core restarts",
      );
      return;
    }

    const delay = Math.min(BASE_BACKOFF_MS * 2 ** (this.#recentCrashes.length - 1), MAX_BACKOFF_MS);
    this.#log.warn({ reason, restartInMs: delay }, "capture exited unexpectedly; restarting");
    this.#restartTimer = setTimeout(() => {
      this.#restartTimer = null;
      this.#restartCount += 1;
      this.start();
    }, delay);
  }
}

/**
 * For logging lines that could not be used. Short, because a line can hold text
 * from the screen, and none of that belongs in a log file: this reaches just
 * past the version, type and timestamp.
 */
function lineStart(line: string): string {
  return line.length > LINE_START_CHARS
    ? `${line.slice(0, LINE_START_CHARS)}… (${String(line.length)} characters)`
    : line;
}

function truncate(text: string): string {
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}
