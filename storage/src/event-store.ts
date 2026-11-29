import type { NewEvent, Session, StoredEvent, SummaryResponse } from "@timefold/contracts";

/** Keyset cursor: "events strictly older than this one", ordered by (ts, id). */
export interface EventCursor {
  ts: number;
  id: number;
}

/** Keyset cursor for sessions: "sessions that started before this one", ordered by (start, id). */
export interface SessionCursor {
  start: number;
  id: number;
}

export interface ListEventsOptions {
  limit: number;
  before?: EventCursor;
}

/** UTC epoch ms, `from` inclusive, `to` exclusive. Validated by the caller. */
export interface TimeRange {
  from: number;
  to: number;
}

export interface ListSessionsOptions extends TimeRange {
  limit: number;
  before?: SessionCursor;
}

export interface RunStart {
  runId: number;
  /** Earlier runs that died without a clean stop, and the stop time written for each. */
  recovered: { runId: number; stoppedAt: number }[];
}

/**
 * Everything core needs from persistence. Core depends on this interface, never
 * on better-sqlite3, so swapping the engine means one new class, not edits
 * across core.
 */
export interface EventStore {
  /** All or nothing: one transaction. Throws if any event can't be written. */
  insertBatch(events: readonly NewEvent[]): void;
  /** Newest first. */
  listEvents(options: ListEventsOptions): StoredEvent[];

  /** Durations for [from, to). See session-queries.ts for the rules. */
  summarize(range: TimeRange): SummaryResponse;
  /** Newest first, clipped to the range. */
  listSessions(options: ListSessionsOptions): Session[];

  /**
   * Records that a core run began. First closes any earlier run that never
   * stopped, writing its missing capture_stopped event at its last sign of life.
   */
  startRun(now: number): RunStart;
  /** Proof of life for crash recovery. Core calls it every 30 s. */
  markRunAlive(runId: number, now: number): void;
  /** Clean stop. */
  finishRun(runId: number, now: number): void;

  /** Checkpoints the WAL and closes the connection. The store is unusable afterwards. */
  close(): void;
}
