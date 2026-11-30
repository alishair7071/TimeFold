import type { NewEvent, StreamChanged } from "@timefold/contracts";
import type { EventStore, InsertResult } from "@timefold/storage";
import type { Logger } from "pino";

export interface EventBatcherOptions {
  store: Pick<EventStore, "insertBatch">;
  logger: Logger;
  /** Flush as soon as this many events are waiting. */
  maxEvents?: number;
  /** Flush at most this long after the first waiting event arrived. Asked per batch. */
  maxDelayMs?: () => number;
  /** Called after each batch that was stored, with the range of its timestamps. */
  onStored?: (change: StreamChanged) => void;
}

const DEFAULT_MAX_EVENTS = 500;
export const DEFAULT_MAX_DELAY_MS = 2_000;
/** While the UI is listening, so a switch shows up well within 2 s. */
export const LIVE_MAX_DELAY_MS = 500;

/**
 * Buffers events and writes them in batches: one transaction per batch instead
 * of one per event.
 *
 * Flushes at 500 events or 2 s after the first waiting event (500 ms while the
 * UI is listening), whichever comes first, and on close(). The cost: a hard
 * kill (Task Manager, power cut) loses whatever is still waiting, at most 2 s
 * worth. The database itself is never damaged, because a batch commits
 * completely or not at all.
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
  readonly #maxDelayMs: () => number;
  readonly #onStored: (change: StreamChanged) => void;
  #pending: NewEvent[] = [];
  #timer: NodeJS.Timeout | null = null;

  constructor(options: EventBatcherOptions) {
    this.#store = options.store;
    this.#log = options.logger.child({ module: "event-batcher" });
    this.#maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    this.#maxDelayMs = options.maxDelayMs ?? (() => DEFAULT_MAX_DELAY_MS);
    this.#onStored = options.onStored ?? (() => undefined);
  }

  add(event: NewEvent): void {
    this.#pending.push(event);
    if (this.#pending.length >= this.#maxEvents) {
      this.flush();
    } else {
      this.#timer ??= setTimeout(() => {
        this.flush();
      }, this.#maxDelayMs());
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

    if (this.#write(batch)) this.#onStored(timeRange(batch));
  }

  /** False if the batch was lost. Kept apart so onStored is never inside a try. */
  #write(batch: readonly NewEvent[]): boolean {
    try {
      this.#report(this.#store.insertBatch(batch));
      return true;
    } catch (error) {
      this.#log.warn({ err: error, size: batch.length }, "batch write failed; retrying once");
    }
    try {
      this.#report(this.#store.insertBatch(batch));
      this.#log.info({ size: batch.length }, "batch write succeeded on retry");
      return true;
    } catch (error) {
      this.#log.error(
        { err: error, size: batch.length, ...timeRange(batch) },
        "batch write failed twice; these events are lost",
      );
      return false;
    }
  }

  #report({ snapshotsWithoutFocus }: InsertResult): void {
    if (snapshotsWithoutFocus === 0) return;
    this.#log.error(
      { count: snapshotsWithoutFocus },
      "texts not stored: no focus event precedes them",
    );
  }

  /** Final flush on shutdown. */
  close(): void {
    this.flush();
  }
}

/** Earliest and latest timestamp. Not first and last: some events are backdated. */
function timeRange(batch: readonly NewEvent[]): StreamChanged {
  let from = Number.MAX_SAFE_INTEGER;
  let to = 0;
  for (const { ts } of batch) {
    from = Math.min(from, ts);
    to = Math.max(to, ts);
  }
  return { from, to };
}
