-- Phase 2: full executable path on focus/title_change rows, a log of core runs,
-- and an index for per-app queries.
--
-- New event types (title_change, idle_*, session_*, system_*, capture_*) need
-- no SQL. There is deliberately no CHECK constraint on `type`: SQLite can't
-- change a CHECK without rebuilding the whole table, and every phase adds
-- types. The contract decides what a valid row is, checked when core writes
-- it and again when storage reads it.

-- NULL on every phase 1 row: that data was never captured, and NULL says so.
ALTER TABLE events ADD COLUMN exe_path TEXT;

CREATE INDEX events_app_ts ON events (app, ts);

-- One row per core run. Lets a run that died without a clean stop (app killed,
-- power cut) still end its last session at the right time: core refreshes
-- last_alive_at every 30 s, and on the next start writes the missing
-- capture_stopped event for any run whose stopped_at is still NULL.
-- See docs/adr/0007.
CREATE TABLE runs (
  run_id        INTEGER PRIMARY KEY,
  started_at    INTEGER NOT NULL,   -- epoch ms, UTC
  last_alive_at INTEGER NOT NULL,   -- epoch ms, UTC; refreshed every 30 s
  stopped_at    INTEGER             -- NULL while running, or after a crash until the next start
) STRICT;
