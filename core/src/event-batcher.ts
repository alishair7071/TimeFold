import type { NewEvent, StreamChanged } from "@timefold/contracts";
import type { EventStore, InsertResult } from "@timefold/storage";
import type { Logger } from "pino";
import type { StoreWriter } from "./store-writer.js";

export interface EventBatcherOptions {
  store: Pick<EventStore, "insertBatch">;
  writer: Pick<StoreWriter, "run">;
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
 * While the maintenance worker is writing, a batch waits its turn (StoreWriter),
 * and events arriving meanwhile join the next one.
 *
 * A failed batch is retried once, straight away. If the retry fails too, the
 * batch is dropped and logged as an error with its size. It is never dropped
 * silently, and never kept forever to block every later batch.
 */
export class EventBatcher {
  readonly #store: Pick<EventStore, "insertBatch">;
  readonly #writer: Pick<StoreWriter, "run">;
  readonly #log: Logger;
  readonly #maxEvents: number;
  readonly #maxDelayMs: () => number;
  readonly #onStored: (change: StreamChanged) => void;
  #pending: NewEvent[] = [];
  #timer: NodeJS.Timeout | null = null;
  #writing: Promise<void> | null = null;

  constructor(options: EventBatcherOptions) {
    this.#store = options.store;
    this.#writer = options.writer;
    this.#log = options.logger.child({ module: "event-batcher" });
    this.#maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    this.#maxDelayMs = options.maxDelayMs ?? (() => DEFAULT_MAX_DELAY_MS);
    this.#onStored = options.onStored ?? (() => undefined);
  }

  add(event: NewEvent): void {
    this.#pending.push(event);
    if (this.#pending.length >= this.#maxEvents) {
      void this.flush();
    } else {
      this.#timer ??= setTimeout(() => {
        void this.flush();
      }, this.#maxDelayMs());
    }
  }

  /** Writes everything waiting, and resolves when it is stored. Never rejects. */
  flush(): Promise<void> {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
    if (this.#writing !== null) return this.#writing;
    if (this.#pending.length === 0) return Promise.resolve();
    this.#writing = this.#writeAll();
    return this.#writing;
  }

  /** The first insert is attempted before this returns. One batch at a time, in order. */
  async #writeAll(): Promise<void> {
    while (this.#pending.length > 0) {
      const batch = this.#pending;
      this.#pending = [];
      if (await this.#write(batch)) this.#onStored(timeRange(batch));
    }
    this.#writing = null;
  }

  /** False if the batch was lost. Kept apart so onStored is never inside a try. */
  async #write(batch: readonly NewEvent[]): Promise<boolean> {
    const insert = () => this.#writer.run(() => this.#store.insertBatch(batch));
    try {
      this.#report(await insert());
      return true;
    } catch (error) {
      this.#log.warn({ err: error, size: batch.length }, "batch write failed; retrying once");
    }
    try {
      this.#report(await insert());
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
  close(): Promise<void> {
    return this.flush();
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
