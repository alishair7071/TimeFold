-- Phase 5: settings, pins, private apps, pauses you asked for, deleted history.

-- A focus event of an app you excluded: pid, app, title and exe_path are NULL.
ALTER TABLE events ADD COLUMN excluded INTEGER NOT NULL DEFAULT 0 CHECK (excluded IN (0, 1));

-- Every type sessions are computed from, as in 003, with four new ones. The same
-- list is SESSION_TYPES in src/session-queries.ts.
DROP INDEX events_boundary;
CREATE INDEX events_boundary ON events (ts, id)
  WHERE type IN ('focus', 'idle_start', 'idle_end', 'session_lock', 'session_unlock', 'system_suspend', 'system_resume', 'capture_started', 'capture_stopped', 'capture_paused', 'capture_resumed', 'history_gap_start', 'history_gap_end');

-- Making an event private takes its title away, so it must leave the index.
CREATE TRIGGER event_titles_removed AFTER UPDATE OF title ON events
WHEN old.type IN ('focus', 'title_change') AND old.title IS NOT NULL AND old.title <> ''
BEGIN
  INSERT INTO search_index (search_index, rowid, title, body)
  VALUES ('delete', old.id, old.title, NULL);
END;

-- One JSON document, validated by the contract, never by SQL.
CREATE TABLE settings (
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  document TEXT    NOT NULL,
  revision INTEGER NOT NULL   -- goes up with every change
) STRICT;

-- What core must remember across restarts and isn't a setting.
CREATE TABLE app_state (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  paused_since   INTEGER,                       -- epoch ms; NULL while recording
  paused_until   INTEGER,                       -- epoch ms; NULL: until resumed
  unmerged_chars INTEGER NOT NULL DEFAULT 0     -- deleted text not yet merged out of the index
) STRICT;
INSERT INTO app_state (id) VALUES (1);

-- Time ranges nothing is ever deleted from automatically.
CREATE TABLE pins (
  id         INTEGER PRIMARY KEY,
  from_ts    INTEGER NOT NULL,   -- epoch ms, UTC, inclusive
  to_ts      INTEGER NOT NULL,   -- exclusive
  label      TEXT    NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK (to_ts > from_ts)
) STRICT;
CREATE INDEX pins_range ON pins (from_ts, to_ts);
