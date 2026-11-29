import type { NewEvent } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import type { Logger } from "pino";

export interface EventBatcherOptions {
  store: Pick<EventStore, "insertBatch">;
  logger: Logger;
  /** Flush as soon as this many events are waiting. */
  maxEvents?: number;
  /** Flush at most this long after the first waiting event arrived. */
  maxDelayMs?: number;
}

const DEFAULT_MAX_EVENTS = 500;
const DEFAULT_MAX_DELAY_MS = 2_000;

/**
 * Buffers events and writes them in batches: one transaction per batch instead
 * of one per event.
 *
 * Flushes at 500 events or 2 s after the first waiting event, whichever comes
 * first, and on close(). The cost: a hard kill (Task Manager, power cut) loses
 * whatever is still waiting, at most 2 s worth. The database itself is never
 * damaged, because a batch commits completely or not at all.
 *
 * A failed batch is retried once, straight away (the usual cause is an external
 * SQLite client holding the write lock past busy_timeout). If the retry fails
 * too, the batch is dropped and logged as an error with its size. It is never
 * dropped silently, and never kept forever to block every later batch.
 */
export class EventBatcher {
  readonly #store: Pick<EventStore, "insertBatch">;
  readonly #log: Logger;
  readonly #maxEvents: number;
  readonly #maxDelayMs: number;
  #pending: NewEvent[] = [];
  #timer: NodeJS.Timeout | null = null;

  constructor(options: EventBatcherOptions) {
    this.#store = options.store;
    this.#log = options.logger.child({ module: "event-batcher" });
    this.#maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    this.#maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  }

  add(event: NewEvent): void {
    this.#pending.push(event);
    if (this.#pending.length >= this.#maxEvents) {
      this.flush();
    } else {
      this.#timer ??= setTimeout(() => {
        this.flush();
      }, this.#maxDelayMs);
    }
  }

  /** Writes everything waiting now. Synchronous: better-sqlite3 is. */
  flush(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    const batch = this.#pending;
    if (batch.length === 0) return;
    this.#pending = [];

    try {
      this.#store.insertBatch(batch);
      return;
    } catch (error) {
      this.#log.warn({ err: error, size: batch.length }, "batch write failed; retrying once");
    }
    try {
      this.#store.insertBatch(batch);
      this.#log.info({ size: batch.length }, "batch write succeeded on retry");
    } catch (error) {
      this.#log.error(
        { err: error, size: batch.length, firstTs: batch[0]?.ts, lastTs: batch.at(-1)?.ts },
        "batch write failed twice; these events are lost",
      );
    }
  }

  /** Final flush on shutdown. */
  close(): void {
    this.flush();
  }
}
