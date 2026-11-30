import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, loadMigrations } from "../src/migration-runner.js";
import { SqliteEventStore } from "../src/sqlite-event-store.js";

// The real migration files, not copies of their SQL: the point is to prove the
// exact file that ships upgrades a phase 1 database.
const REAL_MIGRATIONS = fileURLToPath(new URL("../migrations/", import.meta.url));
const MIGRATION_001 = "001_create_events.sql";

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-m002-"));
  dbPath = join(dir, "timefold.db");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const phase1Rows = [
  {
    type: "focus",
    ts: 1_764_230_400_000,
    pid: 4120,
    app: "Code.exe",
    title: "billing.ts — timefold",
  },
  { type: "focus", ts: 1_764_230_460_000, pid: 912, app: null, title: "" },
  { type: "focus", ts: 1_764_230_520_000, pid: 7, app: "chrome.exe", title: "Café 🦊" },
];

/** A database exactly as phase 1 left it: only migration 001 applied, with history in it. */
function buildPhase1Database(): void {
  const phase1Dir = join(dir, "phase1-migrations");
  mkdirSync(phase1Dir);
  copyFileSync(join(REAL_MIGRATIONS, MIGRATION_001), join(phase1Dir, MIGRATION_001));

  const db = new Database(dbPath);
  expect(applyMigrations(db, loadMigrations(phase1Dir))).toEqual({
    applied: [1],
    currentVersion: 1,
  });
  const insert = db.prepare<[string, number, number, string | null, string]>(
    "INSERT INTO events (type, ts, pid, app, title) VALUES (?, ?, ?, ?, ?)",
  );
  for (const row of phase1Rows) insert.run(row.type, row.ts, row.pid, row.app, row.title);
  db.close();
}

describe("migration 002 on a phase 1 database", () => {
  it("applies cleanly and leaves every phase 1 row unchanged", () => {
    buildPhase1Database();

    const db = new Database(dbPath);
    const report = applyMigrations(db, loadMigrations(REAL_MIGRATIONS));
    expect(report.applied).toContain(2);

    const rows = db
      .prepare("SELECT id, type, ts, pid, app, title, exe_path FROM events ORDER BY id")
      .all();
    expect(rows).toEqual(
      phase1Rows.map((row, index) => ({ id: index + 1, ...row, exe_path: null })),
    );
    // The new table and index exist.
    expect(db.prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 0 });
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'events_app_ts'")
        .get(),
    ).toEqual({ name: "events_app_ts" });
    db.close();
  });

  it("phase 1 rows read back through the store as valid events", () => {
    buildPhase1Database();

    const store = new SqliteEventStore(dbPath);
    expect(store.migrationReport.applied).toContain(2);
    expect(store.listEvents({ limit: 10 })).toEqual(
      phase1Rows
        .map((row, index) => ({ id: index + 1, ...row, exe_path: null, excluded: false }))
        .reverse(),
    );
    store.close();
  });
});
