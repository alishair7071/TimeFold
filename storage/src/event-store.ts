import type { CaptureEvent, StoredEvent } from "@timefold/contracts";

/** Keyset cursor: "events strictly older than this one", ordered by (ts, id). */
export interface EventCursor {
  ts: number;
  id: number;
}

export interface ListEventsOptions {
  limit: number;
  before?: EventCursor;
}

/**
 * Everything core needs from persistence. Core depends on this interface, never
 * on better-sqlite3, so swapping the engine means one new class, not edits
 * across core.
 */
export interface EventStore {
  insertEvent(event: CaptureEvent): void;
  /** Newest first. */
  listEvents(options: ListEventsOptions): StoredEvent[];
  /** Checkpoints the WAL and closes the connection. The store is unusable afterwards. */
  close(): void;
}
