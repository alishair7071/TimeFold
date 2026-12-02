import type {
  AppRef,
  NewEvent,
  Pause,
  Session,
  StoredEvent,
  SummaryResponse,
} from "@timefold/contracts";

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
  /**
   * The current time: how long a session that is still open has lasted so far.
   * Defaults to `to`, which is right unless `to` lies in the past.
   */
  asOf?: number;
}

/** Already safe for FTS5; see core's search-query-parser.ts. */
export interface SearchOptions extends TimeRange {
  match: string;
  app?: string;
  limit: number;
  offset: number;
}

/**
 * A search the index can't serve: one or two characters, shorter than the
 * pieces it is built from, or nothing typed at all.
 */
export interface BrowseOptions extends TimeRange {
  /** The text to look for. Empty means everything, newest first. */
  contains: string;
  app?: string;
  limit: number;
  offset: number;
}

/** Text with MARK_START and MARK_END around the matches. */
export interface SearchHit {
  focusEventId: number;
  app: string | null;
  markedTitle: string;
  /** Null when only titles matched. */
  markedText: string | null;
  ts: number;
  matchCount: number;
  snapshotId: number | null;
  session: Session | null;
}

export interface SearchPage {
  hits: SearchHit[];
  /** Pass as `offset` for the next page; null when there is none. */
  nextOffset: number | null;
  /** Only the newest matches were ranked. */
  capped: boolean;
}

export interface TextSnapshot {
  id: number;
  focusEventId: number;
  ts: number;
  app: string | null;
  title: string;
  text: string;
  truncated: boolean;
}

export interface InsertResult {
  /** Texts that couldn't be stored because no focus event precedes them. */
  snapshotsWithoutFocus: number;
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
  apps: (AppRef & { activeMs: number })[];
}

/** The settings as stored: JSON that core has yet to validate. */
export interface StoredSettings {
  document: string;
  revision: number;
}

/**
 * Another connection is writing. Nothing was written; try again in a moment.
 * Writes never wait for it themselves: better-sqlite3 is synchronous, so waiting
 * would freeze everything else core does.
 */
export class StoreBusyError extends Error {
  constructor(cause: unknown) {
    super("another connection is writing to the database", { cause });
    this.name = "StoreBusyError";
  }
}

export interface RunStart {
  runId: number;
  /** Earlier runs that died without a clean stop, and the stop time written for each. */
  recovered: { runId: number; stoppedAt: number }[];
}

/**
 * Everything core needs from persistence, except deleting (HistoryMaintenance).
 * Core depends on this interface, never on better-sqlite3, so swapping the engine
 * means one new class, not edits across core.
 *
 * Every method that writes may throw StoreBusyError.
 */
export interface EventStore {
  /**
   * All or nothing: one transaction. Throws if any event can't be written.
   * Events go in before texts, so a text finds the focus event it belongs to.
   */
  insertBatch(events: readonly NewEvent[]): InsertResult;
  /** Newest first. */
  listEvents(options: ListEventsOptions): StoredEvent[];

  /** Durations for [from, to). See session-queries.ts for the rules. */
  summarize(range: TimeRange): SummaryResponse;
  /** Newest first (oldest first with `after`), clipped to the range. */
  listSessions(options: ListSessionsOptions): Session[];
  /** One entry per interval between consecutive boundaries (ascending UTC ms). */
  rollup(boundaries: readonly number[], asOf?: number): IntervalTotals[];
  /** The session started by this focus event, or null if it started none. */
  sessionOf(focusEventId: number, asOf: number): Session | null;

  /** One hit per session, best first. */
  search(options: SearchOptions): SearchPage;
  /** The same answer without the index: see BrowseOptions. Newest first. */
  browse(options: BrowseOptions): SearchPage;
  snapshot(id: number): TextSnapshot | null;
  /** The snapshot's text with matches marked, or null if it doesn't match. */
  markedSnapshot(id: number, match: string): string | null;
  /** The newest text read during a session. */
  sessionSnapshot(focusEventId: number): TextSnapshot | null;
  /** The newest text of the same app and title in a time range. */
  earlierSnapshot(
    page: { app: string | null; title: string },
    range: TimeRange,
  ): TextSnapshot | null;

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

  /** Null before they were ever saved. */
  settings(): StoredSettings | null;
  /** Returns the new revision, or null if `expected` isn't the current one. */
  saveSettings(document: string, expected: number): number | null;
  /** The pause under way, also one from before a restart. */
  pause(): Pause | null;
  setPause(pause: Pause | null): void;

  /** Whether any activity was ever recorded (and not deleted). */
  hasActivity(): boolean;
  /** When the first activity still kept happened. */
  oldestActivityAt(): number | null;
  /** Size of the database file. */
  databaseBytes(): number;

  /** Checkpoints the WAL and closes the connection. The store is unusable afterwards. */
  close(): void;
}
