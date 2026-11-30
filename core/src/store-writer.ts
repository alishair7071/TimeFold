import { setTimeout as delay } from "node:timers/promises";
import { StoreBusyError } from "@timefold/storage";
import type { Logger } from "pino";
import type { WriteTurn } from "./maintenance/write-turn.js";

const RETRY_MS = 5;
/** Far longer than any step of the maintenance worker: somebody else holds the lock. */
const GIVE_UP_MS = 60_000;
/** Worth a line in the log. */
const LONG_WAIT_MS = 500;

/**
 * Core's writes, when the maintenance worker may be writing too. The first
 * attempt is made synchronously, so without contention nothing is delayed; after
 * that core waits without blocking, and the worker stands aside.
 */
export class StoreWriter {
  readonly #turn: WriteTurn;
  readonly #log: Logger;
  #longestWaitMs = 0;

  constructor(turn: WriteTurn, logger: Logger) {
    this.#turn = turn;
    this.#log = logger.child({ module: "store-writer" });
  }

  get longestWaitMs(): number {
    return this.#longestWaitMs;
  }

  async run<T>(write: () => T): Promise<T> {
    const first = attempt(write);
    if (first.ok) return first.value;

    const startedAt = performance.now();
    const waited = (): number => performance.now() - startedAt;
    this.#turn.beginWaiting();
    try {
      for (;;) {
        await delay(RETRY_MS);
        const next = attempt(write);
        if (next.ok) return next.value;
        if (waited() > GIVE_UP_MS) throw next.busy;
      }
    } finally {
      this.#turn.endWaiting();
      const ms = Math.round(waited());
      this.#longestWaitMs = Math.max(this.#longestWaitMs, ms);
      if (ms >= LONG_WAIT_MS) this.#log.warn({ ms }, "a write waited long for the database");
    }
  }
}

function attempt<T>(write: () => T): { ok: true; value: T } | { ok: false; busy: StoreBusyError } {
  try {
    return { ok: true, value: write() };
  } catch (error) {
    if (error instanceof StoreBusyError) return { ok: false, busy: error };
    throw error;
  }
}
