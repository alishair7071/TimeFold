import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, loadMigrations } from "../src/migration-runner.js";

// Every test uses a real SQLite file in a temp directory. No in-memory stand-in:
// the point is to exercise exactly what runs against a user's database.
let dir: string;
let migrationsDir: string;
let db: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-storage-"));
  migrationsDir = join(dir, "migrations");
  mkdirSync(migrationsDir);
  writeMigration("001_create_notes.sql", "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT);");
  db = new Database(join(dir, "test.db"));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

function writeMigration(file: string, sql: string): void {
  writeFileSync(join(migrationsDir, file), sql);
}

function appliedVersions(): number[] {
  return db
    .prepare<[], { version: number }>("SELECT version FROM schema_migrations ORDER BY version")
    .all()
    .map((row) => row.version);
}

describe("applyMigrations", () => {
  it("applies pending migrations and records them", () => {
    const report = applyMigrations(db, loadMigrations(migrationsDir));
    expect(report).toEqual({ applied: [1], currentVersion: 1 });
    expect(appliedVersions()).toEqual([1]);
    db.prepare("INSERT INTO notes (body) VALUES ('works')").run();
  });

  it("is idempotent", () => {
    applyMigrations(db, loadMigrations(migrationsDir));
    const second = applyMigrations(db, loadMigrations(migrationsDir));
    expect(second).toEqual({ applied: [], currentVersion: 1 });
    expect(appliedVersions()).toEqual([1]);
  });

  it("applies only the new migration against a database that already has data", () => {
    applyMigrations(db, loadMigrations(migrationsDir));
    db.prepare("INSERT INTO notes (body) VALUES ('keep me')").run();

    writeMigration("002_add_note_ts.sql", "ALTER TABLE notes ADD COLUMN ts INTEGER;");
    const report = applyMigrations(db, loadMigrations(migrationsDir));

    expect(report).toEqual({ applied: [2], currentVersion: 2 });
    expect(appliedVersions()).toEqual([1, 2]);
    expect(db.prepare("SELECT body, ts FROM notes").all()).toEqual([{ body: "keep me", ts: null }]);
  });

  it("rolls back every pending migration when one fails", () => {
    writeMigration("002_good.sql", "CREATE TABLE good (id INTEGER);");
    writeMigration("003_bad.sql", "THIS IS NOT SQL;");

    expect(() => applyMigrations(db, loadMigrations(migrationsDir))).toThrow();

    const tables = db
      .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual([]);
  });

  it("refuses a migration edited after it was applied", () => {
    applyMigrations(db, loadMigrations(migrationsDir));
    writeMigration("001_create_notes.sql", "CREATE TABLE notes (id INTEGER PRIMARY KEY);");
    expect(() => applyMigrations(db, loadMigrations(migrationsDir))).toThrow(/edited after/);
  });

  it("refuses a database newer than the migrations it knows", () => {
    writeMigration("002_future.sql", "CREATE TABLE future (id INTEGER);");
    applyMigrations(db, loadMigrations(migrationsDir));
    rmSync(join(migrationsDir, "002_future.sql"));
    expect(() => applyMigrations(db, loadMigrations(migrationsDir))).toThrow(/newer TimeFold/);
  });
});

describe("loadMigrations", () => {
  it("rejects gaps in numbering", () => {
    writeMigration("003_skipped_two.sql", "SELECT 1;");
    expect(() => loadMigrations(migrationsDir)).toThrow(/without gaps/);
  });

  it("rejects badly named files", () => {
    writeMigration("2_Bad-Name.sql", "SELECT 1;");
    expect(() => loadMigrations(migrationsDir)).toThrow(/does not match/);
  });
});

describe("shipped migrations", () => {
  it("apply cleanly to a fresh database", () => {
    const shipped = fileURLToPath(new URL("../migrations/", import.meta.url));
    const report = applyMigrations(db, loadMigrations(shipped));
    expect(report.applied.length).toBeGreaterThan(0);
    expect(report.applied).toEqual(report.applied.map((_, i) => i + 1));
  });
});
