import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EventStore } from "@timefold/storage";
import type { Logger } from "pino";
import type { CaptureCommand } from "./capture/resolve-capture-path.js";

const TIMEOUT_MS = 15_000;
const MAX_PNG_BYTES = 1_500_000;
/** capture's exit code for "this program has no icon" (see its __main__.py). */
const EXIT_NO_ICON = 3;

export interface AppIconsOptions {
  store: Pick<EventStore, "latestExePath">;
  /** The capture program, which can read icons: Win32 lives there, not in core. */
  program: CaptureCommand;
  dataDir: string;
  logger: Logger;
}

/**
 * Applications' own icons, read from the programs on this machine by a
 * short-lived capture process (`--print-icon`) and kept as PNG files in
 * `<data-dir>/icons`. Nothing is downloaded.
 *
 * A stored icon is refreshed when its program file is newer, and kept when the
 * program is gone: an uninstalled app still shows its logo in old history.
 */
export class AppIcons {
  readonly #store: Pick<EventStore, "latestExePath">;
  readonly #program: CaptureCommand;
  readonly #dir: string;
  readonly #log: Logger;
  /** By program path, for this run. Also remembers "no icon", but never a failure. */
  readonly #known = new Map<string, Promise<Buffer | null>>();
  /** Extractions run one at a time: a first visit would start a dozen processes. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: AppIconsOptions) {
    this.#store = options.store;
    this.#program = options.program;
    this.#dir = join(options.dataDir, "icons");
    this.#log = options.logger.child({ module: "app-icons" });
  }

  /** The PNG, or null if the app has no icon or it can't be read. Never rejects. */
  async get(app: string): Promise<Buffer | null> {
    const exePath = this.#store.latestExePath(app);
    if (exePath === null) return null;

    const known = this.#known.get(exePath);
    const loading = known ?? this.#load(exePath);
    if (known === undefined) this.#known.set(exePath, loading);
    try {
      return await loading;
    } catch (error) {
      // Forgotten, so the next request tries again. The UI shows initials.
      this.#known.delete(exePath);
      this.#log.warn({ err: error, exePath }, "could not read app icon");
      return null;
    }
  }

  /** Forgets an app's icon. Before its history is deleted: that is how it is found. */
  async remove(exe: string): Promise<void> {
    const exePath = this.#store.latestExePath(exe);
    if (exePath === null) return;
    this.#known.delete(exePath);
    await rm(this.#file(exePath), { force: true });
  }

  async removeAll(): Promise<void> {
    this.#known.clear();
    await rm(this.#dir, { recursive: true, force: true });
  }

  #file(exePath: string): string {
    const name = createHash("sha256").update(exePath.toLowerCase()).digest("hex");
    return join(this.#dir, `${name}.png`);
  }

  async #load(exePath: string): Promise<Buffer | null> {
    const file = this.#file(exePath);
    const [storedAt, programAt] = await Promise.all([modifiedAt(file), modifiedAt(exePath)]);
    if (storedAt !== null && (programAt === null || storedAt >= programAt)) return readFile(file);
    if (programAt === null) return null;

    const extraction = this.#queue.then(() => this.#extract(exePath));
    // The queue only orders work; a failed one must not block the next. The
    // failure itself is reported by get().
    this.#queue = extraction.catch(() => undefined);
    const png = await extraction;
    if (png !== null) {
      await mkdir(this.#dir, { recursive: true });
      // Write, then rename: a crash midway never leaves half an image.
      await writeFile(`${file}.tmp`, png);
      await rename(`${file}.tmp`, file);
    }
    return png;
  }

  #extract(exePath: string): Promise<Buffer | null> {
    return new Promise((resolve, reject) => {
      execFile(
        this.#program.command,
        [...this.#program.args, "--print-icon", exePath],
        { encoding: "buffer", timeout: TIMEOUT_MS, maxBuffer: MAX_PNG_BYTES, windowsHide: true },
        (error, stdout) => {
          if (error === null) resolve(stdout);
          else if (error.code === EXIT_NO_ICON) resolve(null);
          else reject(new Error(`--print-icon failed: ${error.message}`, { cause: error }));
        },
      );
    });
  }
}

/** Null if the file doesn't exist or can't be seen. */
async function modifiedAt(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs;
  } catch (error) {
    if (error instanceof Error && "code" in error) return null;
    throw error;
  }
}
