import type { Settings } from "@timefold/contracts";
import type { Breakdown } from "@timefold/storage";
import type { Logger } from "pino";
import type { MaintenanceRunner } from "./maintenance-runner.js";

const EVERY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const GB = 1_000_000_000;
/** Measuring reads the whole database, so not with every prune. */
const MEASURE_EVERY_MS = 6 * 60 * 60 * 1000;

/** Applies the retention settings: on startup, hourly, and when they change. */
export class Pruner {
  readonly #runner: MaintenanceRunner;
  readonly #settings: () => Settings | null;
  readonly #onDeleted: () => void;
  readonly #log: Logger;
  #timer: NodeJS.Timeout | null = null;
  #breakdown: Breakdown | null = null;
  #measuredAt = 0;
  #pruning = false;
  #again = false;
  #stopped = false;

  constructor(options: {
    runner: MaintenanceRunner;
    /** Null while the settings can't be read: then nothing is deleted. */
    settings: () => Settings | null;
    onDeleted: () => void;
    logger: Logger;
  }) {
    this.#runner = options.runner;
    this.#settings = options.settings;
    this.#onDeleted = options.onDeleted;
    this.#log = options.logger.child({ module: "pruner" });
  }

  /** What the space is used for, as last measured. */
  get breakdown(): Breakdown | null {
    return this.#breakdown;
  }

  start(): void {
    this.#timer = setInterval(() => {
      this.pruneSoon();
    }, EVERY_MS);
    this.pruneSoon();
  }

  stop(): void {
    this.#stopped = true;
    if (this.#timer !== null) clearInterval(this.#timer);
  }

  /** At once, or once more after the prune under way. */
  pruneSoon(): void {
    if (this.#stopped) return;
    if (this.#pruning) {
      this.#again = true;
      return;
    }
    this.#pruning = true;
    void this.#prune().finally(() => {
      this.#pruning = false;
      if (!this.#again) return;
      this.#again = false;
      this.pruneSoon();
    });
  }

  /** A deletion changed the sizes. */
  measureSoon(): void {
    this.#measuredAt = 0;
    this.pruneSoon();
  }

  async #prune(): Promise<void> {
    const settings = this.#settings();
    if (settings === null) return;
    const now = Date.now();
    try {
      const outcome = await this.#runner.run({
        kind: "prune",
        options: {
          textBefore: now - settings.textRetentionDays * DAY_MS,
          activityBefore: now - settings.activityRetentionDays * DAY_MS,
          limitBytes: settings.storageLimitGb * GB,
        },
      });
      if (outcome.kind === "stopped") {
        // Something you asked for went first. Carry on afterwards.
        this.#again = !this.#stopped;
        return;
      }
      const deleted = (outcome.pruned?.texts ?? 0) + (outcome.pruned?.events ?? 0);
      if (deleted > 0) this.#onDeleted();
      if (deleted > 0 || now - this.#measuredAt >= MEASURE_EVERY_MS) await this.#measure();
    } catch (error) {
      // Already logged with its details by the runner. The next hour tries again.
      this.#log.warn({ err: error }, "pruning failed; trying again in an hour");
    }
  }

  async #measure(): Promise<void> {
    const outcome = await this.#runner.run({ kind: "measure" });
    if (outcome.kind === "stopped" || outcome.breakdown === undefined) return;
    this.#breakdown = outcome.breakdown;
    this.#measuredAt = Date.now();
  }
}
