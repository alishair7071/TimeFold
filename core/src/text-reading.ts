import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Logger } from "pino";

/** Capture looks for this file before every read (text_reading_switch.py). */
const PAUSE_FILE = "text-reading-paused";

/**
 * The "pause reading text" switch. A file in the data directory rather than a
 * message to capture, for two reasons: a pause survives restarts of everything
 * until you end it, and capture's stdin stays what it is, a pipe whose only
 * meaning is that core is alive.
 */
export class TextReadingSwitch {
  readonly #file: string;
  readonly #log: Logger;

  constructor(dataDir: string, logger: Logger) {
    this.#file = join(dataDir, PAUSE_FILE);
    this.#log = logger.child({ module: "text-reading" });
  }

  get paused(): boolean {
    return existsSync(this.#file);
  }

  set(paused: boolean): void {
    if (paused) writeFileSync(this.#file, "Reading text is paused. Delete this file to resume.\n");
    else rmSync(this.#file, { force: true });
    this.#log.info({ paused }, "text reading switched");
  }
}
