import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { CoreHandshake } from "@timefold/contracts";
import type { ShellConfig } from "./shell-config";
import type { ShellLogger } from "./shell-logger";

const HANDSHAKE_TIMEOUT_MS = 20_000;
/** Core gets this long to stop capture and close the database after stdin closes. */
const STOP_GRACE_MS = 5_000;

export interface RunningCore {
  handshake: CoreHandshake;
  stop(): Promise<void>;
  /** Fires if core exits without being asked to. */
  onUnexpectedExit(listener: (reason: string) => void): void;
}

/**
 * Spawns core and resolves once it prints its handshake line.
 *
 * stdin stays open and unused for core's whole life. Closing it is how the shell
 * asks core to shut down, and if the shell is killed outright the OS closes it,
 * so core shuts down then too and never outlives the app.
 */
export function startCore(config: ShellConfig, log: ShellLogger): Promise<RunningCore> {
  const args = [
    ...config.core.args,
    "--data-dir",
    config.dataDir,
    "--allowed-origin",
    config.ui.origin,
    ...(config.captureBin === undefined ? [] : ["--capture-bin", config.captureBin]),
  ];
  log.info("starting core", { command: config.core.command, args });
  const child: ChildProcess = spawn(config.core.command, args, {
    env: config.core.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  let stopping = false;
  const exitListeners: ((reason: string) => void)[] = [];
  const recentStderr: string[] = [];

  if (child.stderr !== null) {
    createInterface({ input: child.stderr }).on("line", (line) => {
      recentStderr.push(line);
      if (recentStderr.length > 20) recentStderr.shift();
      log.warn("core stderr", { line });
    });
  }

  return new Promise((resolve, reject) => {
    let handshake: CoreHandshake | null = null;
    const timer = setTimeout(() => {
      reject(new Error(`core sent no handshake within ${String(HANDSHAKE_TIMEOUT_MS)} ms`));
      child.kill();
    }, HANDSHAKE_TIMEOUT_MS);

    if (child.stdout === null) throw new Error("core spawned without a stdout pipe");
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (handshake !== null) {
        // Core's stdout is a protocol: one handshake line, then silence.
        log.warn("unexpected output on core stdout", { line });
        return;
      }
      const parsed = CoreHandshake.safeParse(safeJson(line));
      if (!parsed.success) {
        clearTimeout(timer);
        reject(new Error(`core's first stdout line is not a handshake: ${line.slice(0, 200)}`));
        child.kill();
        return;
      }
      handshake = parsed.data;
      clearTimeout(timer);
      log.info("core ready", { apiBaseUrl: handshake.apiBaseUrl, corePid: child.pid });
      resolve({ handshake, stop, onUnexpectedExit: (l) => exitListeners.push(l) });
    });

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      const reason = `core exited (code=${String(code)}, signal=${String(signal)})`;
      if (handshake === null) {
        reject(new Error(`${reason} before its handshake:\n${recentStderr.join("\n")}`));
      } else if (!stopping) {
        log.error(reason, { recentStderr });
        for (const listener of exitListeners) listener(reason);
      }
    });
  });

  async function stop(): Promise<void> {
    if (stopping || child.exitCode !== null) return;
    stopping = true;
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.stdin?.end(); // core's shutdown signal
    const timedOut = await Promise.race([
      exited.then(() => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(true), STOP_GRACE_MS)),
    ]);
    if (timedOut) {
      log.warn("core did not exit after stdin closed; killing it");
      child.kill();
      await exited;
    }
    log.info("core stopped");
  }
}

function safeJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch (error) {
    // Not JSON means "not a handshake", which the caller reports with the line.
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}
