import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { StoredEvent, type CaptureEvent } from "@timefold/contracts";
import type { EventStore, ListEventsOptions } from "./event-store.js";
import { applyMigrations, loadMigrations, type MigrationReport } from "./migration-runner.js";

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
  title: string | null;
}

export class SqliteEventStore implements EventStore {
  readonly migrationReport: MigrationReport;
  readonly #db: Database.Database;
  readonly #insert: Database.Statement<
    [string, number, number | null, string | null, string | null]
  >;
  readonly #listNewest: Database.Statement<[number], EventRow>;
  readonly #listBefore: Database.Statement<[number, number, number], EventRow>;

  /** @param dbPath Where the database file lives. Chosen by the caller, never by storage. */
  constructor(dbPath: string) {
    this.#db = new Database(dbPath);

    // WAL lets readers (the HTTP API, or you in a SQLite client) proceed while a
    // write is in progress, and makes each commit an append instead of a rewrite.
    this.#db.pragma("journal_mode = WAL");
    // With WAL, NORMAL is still crash-safe for the database file; a power cut can
    // lose only the last few commits. FULL would fsync every event for no gain here.
    this.#db.pragma("synchronous = NORMAL");
    // If an external SQLite client briefly holds the write lock, wait instead of
    // failing the insert immediately.
    this.#db.pragma("busy_timeout = 5000");
    this.#db.pragma("foreign_keys = ON");

    this.migrationReport = applyMigrations(this.#db, loadMigrations(MIGRATIONS_DIR));

    this.#insert = this.#db.prepare(
      "INSERT INTO events (type, ts, pid, app, title) VALUES (?, ?, ?, ?, ?)",
    );
    const columns = "id, type, ts, pid, app, title";
    this.#listNewest = this.#db.prepare(
      `SELECT ${columns} FROM events ORDER BY ts DESC, id DESC LIMIT ?`,
    );
    // Row-value comparison: (ts, id) < (?, ?) is exactly "older than the cursor",
    // and SQLite can walk the (ts, id) index for it.
    this.#listBefore = this.#db.prepare(
      `SELECT ${columns} FROM events WHERE (ts, id) < (?, ?) ORDER BY ts DESC, id DESC LIMIT ?`,
    );
  }

  insertEvent(event: CaptureEvent): void {
    // With one event type there is nothing to switch on yet. When phase 2 adds
    // a type without pid/title, these property reads stop compiling, which is
    // the reminder to map each type to its columns here.
    this.#insert.run(event.type, event.ts, event.pid, event.app, event.title);
  }

  listEvents({ limit, before }: ListEventsOptions): StoredEvent[] {
    const rows =
      before === undefined
        ? this.#listNewest.all(limit)
        : this.#listBefore.all(before.ts, before.id, limit);
    return rows.map(toStoredEvent);
  }

  close(): void {
    // Folding the WAL back into the main file leaves a single self-contained
    // .db on disk, which is what you want when opening it in another tool.
    this.#db.pragma("wal_checkpoint(TRUNCATE)");
    this.#db.close();
  }
}

/**
 * Re-validates rows against the contract. Nullable columns mean SQL alone can't
 * promise a focus row has a title; a row that fails here is corruption, and
 * throwing surfaces it instead of handing the UI a half-formed event.
 */
function toStoredEvent(row: EventRow): StoredEvent {
  return StoredEvent.parse(row);
}
