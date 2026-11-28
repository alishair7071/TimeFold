import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "better-sqlite3";

export interface Migration {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrationReport {
  /** Versions applied by this run, ascending. Empty when already up to date. */
  applied: number[];
  /** Highest version recorded after the run. 0 for an empty migration set. */
  currentVersion: number;
}

const FILE_PATTERN = /^(\d{3})_([a-z0-9_]+)\.sql$/;

/**
 * Reads `NNN_name.sql` files from a directory, sorted by version.
 *
 * Strict on purpose: an oddly named .sql file, a duplicate number, or a gap in
 * the sequence all throw. Each of those means a migration is missing or
 * misnamed, and silently skipping it would leave the schema subtly wrong.
 */
export function loadMigrations(dir: string): Migration[] {
  const migrations = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .map((file): Migration => {
      const match = FILE_PATTERN.exec(file);
      if (match?.[1] === undefined || match[2] === undefined) {
        throw new Error(`Migration file "${file}" does not match NNN_lower_snake_name.sql`);
      }
      const sql = readFileSync(join(dir, file), "utf8");
      return {
        version: Number(match[1]),
        name: match[2],
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    })
    .sort((a, b) => a.version - b.version);

  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new Error(
        `Migrations must be numbered 001, 002, ... without gaps or duplicates; ` +
          `found ${String(migration.version).padStart(3, "0")}_${migration.name} at position ${String(index + 1)}`,
      );
    }
  });
  return migrations;
}

interface AppliedRow {
  version: number;
  name: string;
  checksum: string;
}

/**
 * Applies every migration newer than what the database records, forward only.
 *
 * All pending migrations run inside one IMMEDIATE transaction: either the
 * database ends up fully at the newest version, or it is left exactly as it was.
 * IMMEDIATE takes the write lock up front, so a concurrent writer fails here
 * rather than halfway through.
 *
 * Migrations must not contain statements SQLite refuses inside a transaction
 * (VACUUM, PRAGMA journal_mode, ...). Those belong in connection setup.
 *
 * Already-applied migrations are verified by checksum. Editing a migration after
 * it shipped throws: the users who already ran the old text would never get the
 * edit, so the fix must go in a new numbered migration instead.
 */
export function applyMigrations(db: Database, migrations: Migration[]): MigrationReport {
  const run = db.transaction((): MigrationReport => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    INTEGER PRIMARY KEY,
        name       TEXT    NOT NULL,
        checksum   TEXT    NOT NULL,
        applied_at INTEGER NOT NULL  -- epoch milliseconds, UTC
      ) STRICT
    `);

    const recorded = db
      .prepare<[], AppliedRow>(
        "SELECT version, name, checksum FROM schema_migrations ORDER BY version",
      )
      .all();
    const known = new Map(migrations.map((m) => [m.version, m]));

    for (const row of recorded) {
      const migration = known.get(row.version);
      if (migration === undefined) {
        throw new Error(
          `Database has migration ${String(row.version)} (${row.name}) which this build does not know. ` +
            "It was written by a newer TimeFold; downgrading is not supported.",
        );
      }
      if (migration.checksum !== row.checksum) {
        throw new Error(
          `Migration ${String(row.version)} (${row.name}) was edited after it was applied. ` +
            "Revert the edit and put the change in a new migration.",
        );
      }
    }

    const recordedVersions = new Set(recorded.map((row) => row.version));
    const insert = db.prepare(
      "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)",
    );
    const applied: number[] = [];
    for (const migration of migrations) {
      if (recordedVersions.has(migration.version)) continue;
      db.exec(migration.sql);
      insert.run(migration.version, migration.name, migration.checksum, Date.now());
      applied.push(migration.version);
    }

    return { applied, currentVersion: migrations.at(-1)?.version ?? 0 };
  });

  return run.immediate();
}
