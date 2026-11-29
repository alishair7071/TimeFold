import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  StoredEvent,
  type NewEvent,
  type Session,
  type SummaryResponse,
} from "@timefold/contracts";
import type {
  EventStore,
  IntervalTotals,
  ListEventsOptions,
  ListSessionsOptions,
  RunStart,
  TimeRange,
} from "./event-store.js";
import { applyMigrations, loadMigrations, type MigrationReport } from "./migration-runner.js";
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
}

type EventColumns = [
  type: string,
  ts: number,
  pid: number | null,
  app: string | null,
  exePath: string | null,
  title: string | null,
];

interface SessionRow {
  id: number;
  app: string | null;
  title: string;
  start: number;
  end: number;
  started_at: number;
  ended_at: number | null;
}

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

interface ListSessionsParams extends TimeRange {
  limit: number;
  anyApp: 0 | 1;
  app: string | null;
  cursorTs: number;
  cursorId: number;
}

interface OpenRunRow {
  run_id: number;
  last_sign_of_life: number;
}

export class SqliteEventStore implements EventStore {
  readonly migrationReport: MigrationReport;
  readonly #db: Database.Database;
  readonly #insert: Database.Statement<EventColumns>;
  readonly #insertBatch: (events: readonly NewEvent[]) => void;
  readonly #listNewest: Database.Statement<[number], EventRow>;
  readonly #listBefore: Database.Statement<[number, number, number], EventRow>;
  readonly #summary: Database.Statement<[TimeRange], SummaryRow>;
  readonly #sessionsBefore: Database.Statement<[ListSessionsParams], SessionRow>;
  readonly #sessionsAfter: Database.Statement<[ListSessionsParams], SessionRow>;
  readonly #rollup: Database.Statement<[TimeRange & { boundaries: string }], RollupRow>;
  readonly #latestExePath: Database.Statement<[string], { exe_path: string }>;
  readonly #startRun: (now: number) => RunStart;
  readonly #markAlive: Database.Statement<[{ runId: number; now: number }]>;
  readonly #finishRun: Database.Statement<[{ runId: number; now: number }]>;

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

    this.migrationReport = applyMigrations(this.#db, loadMigrations(MIGRATIONS_DIR));

    this.#insert = this.#db.prepare(
      "INSERT INTO events (type, ts, pid, app, exe_path, title) VALUES (?, ?, ?, ?, ?, ?)",
    );
    // db.transaction wraps the function in BEGIN/COMMIT, and ROLLBACK if it
    // throws. One transaction per batch is also what makes batching cheap: one
    // WAL commit instead of one per event.
    this.#insertBatch = this.#db.transaction((events: readonly NewEvent[]) => {
      for (const event of events) this.#insert.run(...toColumns(event));
    });

    const columns = "id, type, ts, pid, app, exe_path, title";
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
  }

  insertBatch(events: readonly NewEvent[]): void {
    if (events.length > 0) this.#insertBatch(events);
  }

  listEvents({ limit, before }: ListEventsOptions): StoredEvent[] {
    const rows =
      before === undefined
        ? this.#listNewest.all(limit)
        : this.#listBefore.all(before.ts, before.id, limit);
    return rows.map(toStoredEvent);
  }

  summarize({ from, to }: TimeRange): SummaryResponse {
    const summary: SummaryResponse = {
      from,
      to,
      activeMs: 0,
      appCount: 0,
      switchCount: 0,
      apps: [],
      longestSession: null,
    };
    for (const row of this.#summary.all({ from, to })) {
      switch (row.kind) {
        case "total":
          // SUM over no sessions is NULL.
          summary.activeMs = row.ms ?? 0;
          summary.switchCount = row.n ?? 0;
          break;
        case "app":
          summary.apps.push({ app: row.app, activeMs: row.ms, sessionCount: row.n });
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
    const { from, to, limit, app, before, after } = options;
    const filter = {
      from,
      to,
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

  rollup(boundaries: readonly number[]): IntervalTotals[] {
    const from = boundaries[0];
    const to = boundaries.at(-1);
    if (from === undefined || to === undefined || boundaries.length < 2) return [];

    const intervals = boundaries.slice(1).map((end, i): IntervalTotals => ({
      from: boundaries[i] ?? end,
      to: end,
      sessionCount: 0,
      apps: [],
    }));
    for (const row of this.#rollup.all({ from, to, boundaries: JSON.stringify(boundaries) })) {
      const interval = intervals[row.i];
      if (interval === undefined)
        throw new Error(`rollup row for unknown interval ${String(row.i)}`);
      interval.apps.push({ app: row.app, activeMs: row.ms });
      interval.sessionCount += row.n;
    }
    return intervals;
  }

  latestExePath(app: string): string | null {
    return this.#latestExePath.get(app)?.exe_path ?? null;
  }

  startRun(now: number): RunStart {
    return this.#startRun(now);
  }

  markRunAlive(runId: number, now: number): void {
    this.#markAlive.run({ runId, now });
  }

  finishRun(runId: number, now: number): void {
    this.#finishRun.run({ runId, now });
  }

  close(): void {
    // Folding the WAL back into the main file leaves a single self-contained
    // .db on disk, which is what you want when opening it in another tool.
    this.#db.pragma("wal_checkpoint(TRUNCATE)");
    this.#db.close();
  }
}

/**
 * Which columns each event type fills. The switch is exhaustive: a new event
 * type won't compile until it's mapped here.
 */
function toColumns(event: NewEvent): EventColumns {
  switch (event.type) {
    case "focus":
    case "title_change":
      return [event.type, event.ts, event.pid, event.app, event.exe_path, event.title];
    case "idle_start":
    case "idle_end":
    case "session_lock":
    case "session_unlock":
    case "system_suspend":
    case "system_resume":
      return [event.type, event.ts, null, null, null, null];
    case "capture_started":
    case "capture_stopped":
      return [event.type, event.ts, event.pid, null, null, null];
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
    case "title_change":
      return StoredEvent.parse({ id, type, ts, pid, app, exe_path, title });
    case "capture_started":
    case "capture_stopped":
      return StoredEvent.parse({ id, type, ts, pid });
    default:
      // Presence events. An unknown type fails to parse, as it should.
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
  };
}
