import type { NewEvent, Session, StoredEvent, SummaryResponse } from "@timefold/contracts";

/** Keyset cursor: "events strictly older than this one", ordered by (ts, id). */
export interface EventCursor {
  ts: number;
  id: number;
}

/** A place in the session order, (startedAt, id). */
export interface SessionPosition {
  startedAt: number;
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
  /** Only this app; null is sessions whose process couldn't be read. Omit for all. */
  app?: string | null;
  /** Newest first, strictly before this position. Mutually exclusive with `after`. */
  before?: SessionPosition;
  /** Oldest first, strictly after this position. */
  after?: SessionPosition;
}

/** Active time between two consecutive rollup boundaries. */
export interface IntervalTotals {
  from: number;
  to: number;
  sessionCount: number;
  /** Every app, largest first. Never truncated: the caller decides what to name. */
  apps: { app: string | null; activeMs: number }[];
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
  /** Newest first (oldest first with `after`), clipped to the range. */
  listSessions(options: ListSessionsOptions): Session[];
  /** One entry per interval between consecutive boundaries (ascending UTC ms). */
  rollup(boundaries: readonly number[]): IntervalTotals[];

  /**
   * Where the program with this file name was last seen running, or null.
   * Core reads icons only from these paths, never from one a client sends.
   */
  latestExePath(app: string): string | null;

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
