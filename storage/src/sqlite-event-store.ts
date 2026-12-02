import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  StoredEvent,
  type NewEvent,
  type Pause,
  type Session,
  type SummaryResponse,
  type TextSnapshotEvent,
} from "@timefold/contracts";
import {
  StoreBusyError,
  type EventStore,
  type InsertResult,
  type IntervalTotals,
  type ListEventsOptions,
  type ListSessionsOptions,
  type RunStart,
  type SearchHit,
  type BrowseOptions,
  type SearchOptions,
  type SearchPage,
  type StoredSettings,
  type TextSnapshot,
  type TimeRange,
} from "./event-store.js";
import { applyMigrations, loadMigrations, type MigrationReport } from "./migration-runner.js";
import {
  EARLIER_SNAPSHOT_SQL,
  likePattern,
  MARKED_ROW_SQL,
  markOccurrences,
  MAX_TEXT_CANDIDATES,
  MAX_TITLE_CANDIDATES,
  SESSION_SNAPSHOT_SQL,
  TEXT_MATCHES_SQL,
  TEXT_SCAN_SQL,
  TITLE_MATCHES_SQL,
  TITLE_SCAN_SQL,
} from "./search-queries.js";
import {
  ROLLUP_SQL,
  SESSIONS_AFTER_SQL,
  SESSIONS_BEFORE_SQL,
  SUMMARY_SQL,
} from "./session-queries.js";

/**
 * Resolved relative to this module, so it works from source and from core's
 * production bundle alike, as long as the bundle keeps `migrations/` one level
 * above the directory holding the code (see scripts/build.ts).
 */
const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

interface EventRow {
  id: number;
  type: string;
  ts: number;
  pid: number | null;
  app: string | null;
  exe_path: string | null;
  title: string | null;
  excluded: 0 | 1;
}

type EventColumns = [
  type: string,
  ts: number,
  pid: number | null,
  app: string | null,
  exePath: string | null,
  title: string | null,
  excluded: 0 | 1,
];

interface SessionRow {
  id: number;
  app: string | null;
  title: string;
  start: number;
  end: number;
  started_at: number;
  ended_at: number | null;
  follows: 0 | 1;
}

type RangeParams = Required<TimeRange>;

interface MatchParams extends TimeRange {
  match: string;
  anyApp: 0 | 1;
  app: string | null;
  limit: number;
}

interface MatchRow {
  id: number;
  /** Null for a title recorded before any focus event. */
  focusEventId: number | null;
  ts: number;
  app: string | null;
  /** bm25: more negative is better. */
  rank: number;
}

interface ScanParams extends TimeRange {
  /** A LIKE pattern piece, already escaped. Empty matches every row. */
  like: string;
  anyApp: 0 | 1;
  app: string | null;
  limit: number;
}

/** A row found by scanning, which carries its own text: nothing marks it for us. */
interface ScanRow {
  id: number;
  focusEventId: number | null;
  ts: number;
  app: string | null;
  title: string;
  /** Captured texts only; a title row has none. */
  text?: string;
}

interface SnapshotRow {
  id: number;
  ts: number;
  focus_event_id: number;
  app: string | null;
  title: string;
  text: string;
  truncated: 0 | 1;
}

/** How fast a match loses value with age, and how much age counts next to relevance. */
const RECENCY_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
const RECENCY_WEIGHT = 0.3;
/** A title names a page; text shows what was on it. Text wins when both match well. */
const TITLE_WEIGHT = 0.8;

/** SUMMARY_SQL returns three kinds of row; each fills the columns it needs. */
type SummaryRow =
  | { kind: "total"; ms: number | null; n: number | null }
  | { kind: "app"; ms: number; n: number; app: string | null }
  | ({ kind: "longest" } & SessionRow);

interface RollupRow {
  i: number;
  app: string | null;
  ms: number;
  n: number;
}

interface ListSessionsParams extends RangeParams {
  limit: number;
  anyApp: 0 | 1;
  app: string | null;
  cursorTs: number;
  cursorId: number;
}

type TextSnapshotParams = Omit<TextSnapshotEvent, "v" | "type" | "exe_path" | "truncated"> & {
  truncated: 0 | 1;
};

interface OpenRunRow {
  run_id: number;
  last_sign_of_life: number;
}

export class SqliteEventStore implements EventStore {
  readonly migrationReport: MigrationReport;
  readonly #db: Database.Database;
  readonly #insert: Database.Statement<EventColumns>;
  readonly #insertBatch: (events: readonly NewEvent[]) => InsertResult;
  readonly #listNewest: Database.Statement<[number], EventRow>;
  readonly #listBefore: Database.Statement<[number, number, number], EventRow>;
  readonly #summary: Database.Statement<[RangeParams], SummaryRow>;
  readonly #sessionsBefore: Database.Statement<[ListSessionsParams], SessionRow>;
  readonly #sessionsAfter: Database.Statement<[ListSessionsParams], SessionRow>;
  readonly #rollup: Database.Statement<[RangeParams & { boundaries: string }], RollupRow>;
  readonly #focusTime: Database.Statement<[number], { ts: number }>;
  readonly #textMatches: Database.Statement<[MatchParams], MatchRow>;
  readonly #titleMatches: Database.Statement<[MatchParams], MatchRow>;
  readonly #textScan: Database.Statement<[ScanParams], ScanRow>;
  readonly #titleScan: Database.Statement<[ScanParams], ScanRow>;
  readonly #markedRow: Database.Statement<
    [{ match: string; id: number }],
    { title: string; body: string | null }
  >;
  readonly #snapshot: Database.Statement<[number], SnapshotRow>;
  readonly #sessionSnapshot: Database.Statement<[{ focusEventId: number }], SnapshotRow>;
  readonly #earlierSnapshot: Database.Statement<
    [{ app: string | null; title: string; since: number; before: number }],
    SnapshotRow
  >;
  readonly #latestExePath: Database.Statement<[string], { exe_path: string }>;
  readonly #startRun: (now: number) => RunStart;
  readonly #markAlive: Database.Statement<[{ runId: number; now: number }]>;
  readonly #finishRun: Database.Statement<[{ runId: number; now: number }]>;
  readonly #settings: Database.Statement<[], StoredSettings>;
  readonly #saveSettings: (document: string, expected: number) => number | null;
  readonly #pause: Database.Statement<[], { since: number; until: number | null }>;
  readonly #setPause: Database.Statement<[{ since: number | null; until: number | null }]>;
  readonly #oldestFocus: Database.Statement<[], { ts: number | null }>;

  /** @param dbPath Where the database file lives. Chosen by the caller, never by storage. */
  constructor(dbPath: string) {
    this.#db = new Database(dbPath);

    // WAL lets readers (the HTTP API, or you in a SQLite client) proceed while a
    // write is in progress, and makes each commit an append instead of a rewrite.
    this.#db.pragma("journal_mode = WAL");
    // With WAL, NORMAL is still crash-safe for the database file; a power cut can
    // lose only the last few commits. FULL would fsync every batch for no gain here.
    this.#db.pragma("synchronous = NORMAL");
    // If an external SQLite client briefly holds the write lock, wait instead of
    // failing the insert immediately.
    this.#db.pragma("busy_timeout = 5000");
    this.#db.pragma("foreign_keys = ON");
    // Freed space is overwritten with zeros, so what you delete is really gone
    // from the file. The search index frees space while merging on inserts, too.
    this.#db.pragma("secure_delete = ON");
    reclaimableOnce(this.#db);

    this.migrationReport = applyMigrations(this.#db, loadMigrations(MIGRATIONS_DIR));
    // From here on, never wait for another writer (see StoreBusyError). Waiting was
    // right during startup, when nothing else is going on.
    this.#db.pragma("busy_timeout = 0");
    // Folding the log back into the file waits for the disk, up to 0.7 s measured
    // during a large deletion, so it isn't done on this connection: the hourly
    // maintenance does it, and so does close(). The limit is only for a day when
    // maintenance keeps failing.
    this.#db.pragma("wal_autocheckpoint = 20000");

    this.#insert = this.#db.prepare(
      "INSERT INTO events (type, ts, pid, app, exe_path, title, excluded) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    // db.transaction wraps the function in BEGIN/COMMIT, and ROLLBACK if it
    // throws. One transaction per batch is also what makes batching cheap: one
    // WAL commit instead of one per event.
    // Inserts nothing when no focus event precedes the text (changes = 0).
    const insertSnapshot = this.#db.prepare<[TextSnapshotParams]>(`
      INSERT INTO text_snapshots
        (ts, focus_event_id, pid, app, text_hash, char_count, truncated, title, text)
      SELECT @ts, id, @pid, @app, @text_hash, @char_count, @truncated, @title, @text
      FROM events WHERE type = 'focus' AND ts <= @ts ORDER BY ts DESC, id DESC LIMIT 1`);
    this.#insertBatch = this.#db.transaction((events: readonly NewEvent[]): InsertResult => {
      const snapshots: TextSnapshotEvent[] = [];
      for (const event of events) {
        if (event.type === "text_snapshot") snapshots.push(event);
        else this.#insert.run(...toColumns(event));
      }
      let snapshotsWithoutFocus = 0;
      for (const { ts, pid, app, text_hash, char_count, truncated, title, text } of snapshots) {
        const { changes } = insertSnapshot.run({
          ...{ ts, pid, app, text_hash, char_count, title, text },
          truncated: truncated ? 1 : 0,
        });
        if (changes === 0) snapshotsWithoutFocus += 1;
      }
      return { snapshotsWithoutFocus };
    });

    const columns = "id, type, ts, pid, app, exe_path, title, excluded";
    this.#listNewest = this.#db.prepare(
      `SELECT ${columns} FROM events ORDER BY ts DESC, id DESC LIMIT ?`,
    );
    // Row-value comparison: (ts, id) < (?, ?) is exactly "older than the cursor",
    // and SQLite can walk the (ts, id) index for it.
    this.#listBefore = this.#db.prepare(
      `SELECT ${columns} FROM events WHERE (ts, id) < (?, ?) ORDER BY ts DESC, id DESC LIMIT ?`,
    );

    this.#summary = this.#db.prepare(SUMMARY_SQL);
    this.#sessionsBefore = this.#db.prepare(SESSIONS_BEFORE_SQL);
    this.#sessionsAfter = this.#db.prepare(SESSIONS_AFTER_SQL);
    this.#rollup = this.#db.prepare(ROLLUP_SQL);
    this.#focusTime = this.#db.prepare("SELECT ts FROM events WHERE id = ? AND type = 'focus'");
    this.#textMatches = this.#db.prepare(TEXT_MATCHES_SQL);
    this.#titleMatches = this.#db.prepare(TITLE_MATCHES_SQL);
    this.#textScan = this.#db.prepare(TEXT_SCAN_SQL);
    this.#titleScan = this.#db.prepare(TITLE_SCAN_SQL);
    this.#markedRow = this.#db.prepare(MARKED_ROW_SQL);
    this.#snapshot = this.#db.prepare("SELECT * FROM text_snapshots WHERE id = ?");
    this.#sessionSnapshot = this.#db.prepare(SESSION_SNAPSHOT_SQL);
    this.#earlierSnapshot = this.#db.prepare(EARLIER_SNAPSHOT_SQL);
    this.#latestExePath = this.#db.prepare(
      "SELECT exe_path FROM events WHERE app = ? AND exe_path IS NOT NULL ORDER BY ts DESC LIMIT 1",
    );

    // A dead run's last sign of life is the later of its last heartbeat and its
    // newest stored event. Events are flushed every 2 s but the heartbeat only
    // every 30 s, so a focus event can be newer than last_alive_at. Stopping
    // before it would leave that focus open until the next run's start.
    const findOpenRuns = this.#db.prepare<[], OpenRunRow>(`
      SELECT run_id,
        MAX(last_alive_at, COALESCE((SELECT MAX(ts) FROM events WHERE ts >= started_at), 0))
          AS last_sign_of_life
      FROM runs WHERE stopped_at IS NULL ORDER BY run_id`);
    const closeRun = this.#db.prepare<[{ runId: number; stoppedAt: number }]>(
      "UPDATE runs SET stopped_at = @stoppedAt WHERE run_id = @runId",
    );
    const insertRun = this.#db.prepare<[{ now: number }]>(
      "INSERT INTO runs (started_at, last_alive_at) VALUES (@now, @now)",
    );
    this.#startRun = this.#db.transaction((now: number): RunStart => {
      const recovered = findOpenRuns.all().map((run) => {
        // Exactly the event a clean stop writes, so the duration query has one
        // rule for both. pid is unknown: that process is long gone.
        this.#insert.run(
          ...toColumns({ type: "capture_stopped", ts: run.last_sign_of_life, pid: null }),
        );
        closeRun.run({ runId: run.run_id, stoppedAt: run.last_sign_of_life });
        return { runId: run.run_id, stoppedAt: run.last_sign_of_life };
      });
      const runId = Number(insertRun.run({ now }).lastInsertRowid);
      return { runId, recovered };
    });
    this.#markAlive = this.#db.prepare(
      "UPDATE runs SET last_alive_at = @now WHERE run_id = @runId",
    );
    this.#finishRun = this.#db.prepare(
      "UPDATE runs SET last_alive_at = @now, stopped_at = @now WHERE run_id = @runId",
    );

    this.#settings = this.#db.prepare("SELECT document, revision FROM settings");
    const insertSettings = this.#db.prepare<[string]>(
      "INSERT INTO settings (id, document, revision) VALUES (1, ?, 1) ON CONFLICT DO NOTHING",
    );
    const updateSettings = this.#db.prepare<[string, number]>(
      "UPDATE settings SET document = ?, revision = revision + 1 WHERE revision = ?",
    );
    this.#saveSettings = (document, expected) => {
      const { changes } =
        expected === 0 ? insertSettings.run(document) : updateSettings.run(document, expected);
      return changes === 0 ? null : expected + 1;
    };
    this.#pause = this.#db.prepare(
      "SELECT paused_since AS since, paused_until AS until FROM app_state WHERE paused_since IS NOT NULL",
    );
    this.#setPause = this.#db.prepare(
      "UPDATE app_state SET paused_since = @since, paused_until = @until",
    );
    this.#oldestFocus = this.#db.prepare("SELECT MIN(ts) AS ts FROM events WHERE type = 'focus'");
  }

  insertBatch(events: readonly NewEvent[]): InsertResult {
    return writing(() => this.#insertBatch(events));
  }

  listEvents({ limit, before }: ListEventsOptions): StoredEvent[] {
    const rows =
      before === undefined
        ? this.#listNewest.all(limit)
        : this.#listBefore.all(before.ts, before.id, limit);
    return rows.map(toStoredEvent);
  }

  summarize({ from, to, asOf = to }: TimeRange): SummaryResponse {
    const summary: SummaryResponse = {
      from,
      to,
      activeMs: 0,
      appCount: 0,
      switchCount: 0,
      apps: [],
      longestSession: null,
    };
    for (const row of this.#summary.all({ from, to, asOf })) {
      switch (row.kind) {
        case "total":
          // SUM over no sessions is NULL.
          summary.activeMs = row.ms ?? 0;
          summary.switchCount = row.n ?? 0;
          break;
        case "app":
          summary.apps.push({
            app: row.app,
            activeMs: row.ms,
            sessionCount: row.n,
          });
          break;
        case "longest":
          summary.longestSession = toSession(row);
          break;
      }
    }
    summary.appCount = summary.apps.length;
    return summary;
  }

  listSessions(options: ListSessionsOptions): Session[] {
    const { from, to, asOf = to, limit, app, before, after } = options;
    const filter = {
      from,
      to,
      asOf,
      limit,
      anyApp: app === undefined ? 1 : 0,
      app: app ?? null,
    } as const;
    const rows =
      after === undefined
        ? this.#sessionsBefore.all({
            ...filter,
            // No cursor: start above every real session so the first page is the newest.
            cursorTs: before?.startedAt ?? Number.MAX_SAFE_INTEGER,
            cursorId: before?.id ?? Number.MAX_SAFE_INTEGER,
          })
        : this.#sessionsAfter.all({ ...filter, cursorTs: after.startedAt, cursorId: after.id });
    return rows.map(toSession);
  }

  rollup(boundaries: readonly number[], asOf = boundaries.at(-1) ?? 0): IntervalTotals[] {
    const from = boundaries[0];
    const to = boundaries.at(-1);
    if (from === undefined || to === undefined || boundaries.length < 2) return [];

    const intervals = boundaries.slice(1).map((end, i): IntervalTotals => ({
      from: boundaries[i] ?? end,
      to: end,
      sessionCount: 0,
      apps: [],
    }));
    for (const row of this.#rollup.all({
      from,
      to,
      asOf,
      boundaries: JSON.stringify(boundaries),
    })) {
      const interval = intervals[row.i];
      if (interval === undefined)
        throw new Error(`rollup row for unknown interval ${String(row.i)}`);
      interval.apps.push({ app: row.app, activeMs: row.ms });
      interval.sessionCount += row.n;
    }
    return intervals;
  }

  sessionOf(focusEventId: number, asOf: number): Session | null {
    const focus = this.#focusTime.get(focusEventId);
    if (focus === undefined) return null;
    // One millisecond is enough to overlap the session; its real times come along.
    const range = { from: focus.ts, to: focus.ts + 1, asOf, limit: 10 };
    const session = this.listSessions(range).find(({ id }) => id === focusEventId);
    return session ?? null;
  }

  search({ match, from, to, asOf = to, app, limit, offset }: SearchOptions): SearchPage {
    const params = {
      match,
      from,
      to,
      anyApp: app === undefined ? 1 : 0,
      app: app ?? null,
    } as const;
    const texts = this.#textMatches.all({ ...params, limit: MAX_TEXT_CANDIDATES });
    const titles = this.#titleMatches.all({ ...params, limit: MAX_TITLE_CANDIDATES });
    const page = this.#collect(
      rankBySession(texts, titles, asOf),
      asOf,
      limit,
      offset,
      (best, group) => {
        const marked = this.#markedRow.get({ match, id: best.id });
        if (marked === undefined) return null;
        return { title: marked.title, body: group.text === null ? null : (marked.body ?? "") };
      },
    );
    return { ...page, capped: capped(texts.length, titles.length) };
  }

  browse({ contains, from, to, asOf = to, app, limit, offset }: BrowseOptions): SearchPage {
    const params = {
      like: likePattern(contains),
      from,
      to,
      anyApp: app === undefined ? 1 : 0,
      app: app ?? null,
    } as const;
    const texts = this.#textScan.all({ ...params, limit: MAX_TEXT_CANDIDATES });
    const titles = this.#titleScan.all({ ...params, limit: MAX_TITLE_CANDIDATES });
    const page = this.#collect(
      groupByRecency(texts, titles),
      asOf,
      limit,
      offset,
      (best, group) => ({
        title: markOccurrences(best.title, contains),
        body: group.text === null ? null : markOccurrences(group.text.text ?? "", contains),
      }),
    );
    return { ...page, capped: capped(texts.length, titles.length) };
  }

  /**
   * The page of results both searches end with: one hit per group, skipping
   * the groups that turn out to be nothing, and where the next page starts.
   */
  #collect<R extends { id: number; ts: number; app: string | null }>(
    groups: readonly MatchGroup<R>[],
    asOf: number,
    limit: number,
    offset: number,
    mark: (best: R, group: MatchGroup<R>) => { title: string; body: string | null } | null,
  ): Omit<SearchPage, "capped"> {
    const hits: SearchHit[] = [];
    let index = offset;
    for (; index < groups.length && hits.length < limit; index += 1) {
      const group = groups[index];
      if (group === undefined) break;
      const session = this.sessionOf(group.focusEventId, asOf);
      // Not a session, and no text was read: just passing through a window.
      // With text it stays findable, as a moment without a session.
      if (session === null && group.text === null) continue;
      const best = group.text ?? group.title;
      const marked = best === null ? null : mark(best, group);
      if (best === null || marked === null) continue;
      hits.push({
        focusEventId: group.focusEventId,
        app: best.app,
        markedTitle: marked.title,
        markedText: marked.body,
        ts: best.ts,
        matchCount: group.matchCount,
        snapshotId: group.text?.id ?? null,
        session,
      });
    }
    return { hits, nextOffset: index < groups.length ? index : null };
  }

  snapshot(id: number): TextSnapshot | null {
    return toSnapshot(this.#snapshot.get(id));
  }

  markedSnapshot(id: number, match: string): string | null {
    return this.#markedRow.get({ match, id })?.body ?? null;
  }

  sessionSnapshot(focusEventId: number): TextSnapshot | null {
    return toSnapshot(this.#sessionSnapshot.get({ focusEventId }));
  }

  earlierSnapshot(
    { app, title }: { app: string | null; title: string },
    { from, to }: TimeRange,
  ): TextSnapshot | null {
    return toSnapshot(this.#earlierSnapshot.get({ app, title, since: from, before: to }));
  }

  latestExePath(app: string): string | null {
    return this.#latestExePath.get(app)?.exe_path ?? null;
  }

  startRun(now: number): RunStart {
    return writing(() => this.#startRun(now));
  }

  markRunAlive(runId: number, now: number): void {
    writing(() => this.#markAlive.run({ runId, now }));
  }

  finishRun(runId: number, now: number): void {
    writing(() => this.#finishRun.run({ runId, now }));
  }

  settings(): StoredSettings | null {
    return this.#settings.get() ?? null;
  }

  saveSettings(document: string, expected: number): number | null {
    return writing(() => this.#saveSettings(document, expected));
  }

  pause(): Pause | null {
    return this.#pause.get() ?? null;
  }

  setPause(pause: Pause | null): void {
    writing(() => this.#setPause.run({ since: pause?.since ?? null, until: pause?.until ?? null }));
  }

  hasActivity(): boolean {
    return this.oldestActivityAt() !== null;
  }

  oldestActivityAt(): number | null {
    return this.#oldestFocus.get()?.ts ?? null;
  }

  databaseBytes(): number {
    const pages = this.#db.pragma("page_count", { simple: true });
    const size = this.#db.pragma("page_size", { simple: true });
    return Number(pages) * Number(size);
  }

  close(): void {
    // Folding the WAL back into the main file leaves a single self-contained
    // .db on disk, which is what you want when opening it in another tool.
    this.#db.pragma("wal_checkpoint(TRUNCATE)");
    this.#db.close();
  }
}

/**
 * Lets the file shrink after deleting (PRAGMA incremental_vacuum). The setting is
 * part of the file's layout, so an existing database has to be rewritten once:
 * 50 ms at 3 MB, 7 s at 280 MB. Not a migration, because VACUUM can't run inside
 * a transaction.
 */
function reclaimableOnce(db: Database.Database): void {
  const INCREMENTAL = 2;
  if (db.pragma("auto_vacuum", { simple: true }) === INCREMENTAL) return;
  db.pragma("auto_vacuum = INCREMENTAL");
  db.exec("VACUUM");
}

function writing<T>(write: () => T): T {
  try {
    return write();
  } catch (error) {
    // Also SQLITE_BUSY_SNAPSHOT and the like.
    if (error instanceof Database.SqliteError && error.code.startsWith("SQLITE_BUSY")) {
      throw new StoreBusyError(error);
    }
    throw error;
  }
}

/**
 * Which columns each event type fills. The switch is exhaustive: a new event
 * type won't compile until it's mapped here.
 */
function toColumns(event: Exclude<NewEvent, TextSnapshotEvent>): EventColumns {
  switch (event.type) {
    case "focus":
    case "title_change": {
      const excluded = event.type === "focus" && event.excluded ? 1 : 0;
      return [event.type, event.ts, event.pid, event.app, event.exe_path, event.title, excluded];
    }
    case "idle_start":
    case "idle_end":
    case "session_lock":
    case "session_unlock":
    case "system_suspend":
    case "system_resume":
    case "capture_paused":
    case "capture_resumed":
    case "history_gap_start":
    case "history_gap_end":
      return [event.type, event.ts, null, null, null, null, 0];
    case "capture_started":
    case "capture_stopped":
      return [event.type, event.ts, event.pid, null, null, null, 0];
  }
}

/**
 * Picks the columns that belong to the row's type, then re-validates against
 * the contract. Nullable columns mean SQL alone can't promise a focus row has a
 * title; a row that fails here is corruption, and throwing surfaces it instead
 * of handing the UI a half-formed event.
 */
function toStoredEvent(row: EventRow): StoredEvent {
  const { id, type, ts, pid, app, exe_path, title } = row;
  switch (type) {
    case "focus":
      return StoredEvent.parse({
        ...{ id, type, ts, pid, app, exe_path, title },
        excluded: row.excluded === 1,
      });
    case "title_change":
      return StoredEvent.parse({ id, type, ts, pid, app, exe_path, title });
    case "capture_started":
    case "capture_stopped":
      return StoredEvent.parse({ id, type, ts, pid });
    default:
      // Events that are only a moment. An unknown type fails to parse, as it should.
      return StoredEvent.parse({ id, type, ts });
  }
}

function toSession(row: SessionRow): Session {
  const { id, app, title, start, end } = row;
  return {
    id,
    app,
    title,
    start,
    end,
    durationMs: end - start,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    followsPrevious: row.follows === 1,
  };
}

function toSnapshot(row: SnapshotRow | undefined): TextSnapshot | null {
  if (row === undefined) return null;
  const { id, focus_event_id, ts, app, title, text, truncated } = row;
  return { id, focusEventId: focus_event_id, ts, app, title, text, truncated: truncated === 1 };
}

interface MatchGroup<R = MatchRow> {
  focusEventId: number;
  /** The session's best matching text, and best matching title. */
  text: R | null;
  title: R | null;
  matchCount: number;
  score: number;
}

/** Only the newest candidates were looked at, so there may be older matches. */
function capped(texts: number, titles: number): boolean {
  return texts === MAX_TEXT_CANDIDATES || titles === MAX_TITLE_CANDIDATES;
}

/**
 * One group per focus event, newest first. A scan has nothing to rank by: it
 * finds whether a row contains the text, not how well it matches.
 */
function groupByRecency(
  texts: readonly ScanRow[],
  titles: readonly ScanRow[],
): MatchGroup<ScanRow>[] {
  const groups = new Map<number, MatchGroup<ScanRow>>();
  const add = (row: ScanRow, kind: "text" | "title"): void => {
    if (row.focusEventId === null) return;
    const group = groups.get(row.focusEventId) ?? {
      focusEventId: row.focusEventId,
      text: null,
      title: null,
      matchCount: 0,
      score: 0,
    };
    group.matchCount += 1;
    group.score = Math.max(group.score, row.ts);
    const current = group[kind];
    if (current === null || row.ts > current.ts) group[kind] = row;
    groups.set(row.focusEventId, group);
  };
  for (const row of texts) add(row, "text");
  for (const row of titles) add(row, "title");
  return [...groups.values()].sort((a, b) => b.score - a.score || b.focusEventId - a.focusEventId);
}

/** One group per focus event, best first: relevance blended with recency. */
function rankBySession(
  texts: readonly MatchRow[],
  titles: readonly MatchRow[],
  now: number,
): MatchGroup[] {
  // bm25 has no fixed scale, so it is compared with the best match of its kind.
  const bestText = Math.min(...texts.map(({ rank }) => rank), -Number.MIN_VALUE);
  const bestTitle = Math.min(...titles.map(({ rank }) => rank), -Number.MIN_VALUE);
  const groups = new Map<number, MatchGroup>();

  const add = (row: MatchRow, kind: "text" | "title", best: number, weight: number): void => {
    if (row.focusEventId === null) return;
    const recency = 0.5 ** (Math.max(0, now - row.ts) / RECENCY_HALF_LIFE_MS);
    const score = (1 - RECENCY_WEIGHT) * weight * (row.rank / best) + RECENCY_WEIGHT * recency;
    const group = groups.get(row.focusEventId) ?? {
      focusEventId: row.focusEventId,
      text: null,
      title: null,
      matchCount: 0,
      score: 0,
    };
    group.matchCount += 1;
    group.score = Math.max(group.score, score);
    // bm25: more negative is better.
    if (row.rank < (group[kind]?.rank ?? 0) || group[kind] === null) group[kind] = row;
    groups.set(row.focusEventId, group);
  };
  for (const row of texts) add(row, "text", bestText, 1);
  for (const row of titles) add(row, "title", bestTitle, TITLE_WEIGHT);

  return [...groups.values()].sort((a, b) => b.score - a.score || b.focusEventId - a.focusEventId);
}
