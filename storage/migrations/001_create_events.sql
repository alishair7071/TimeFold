-- One row per captured event. Columns beyond (id, type, ts) are nullable at the
-- SQL level on purpose: later event types (idle, url_visit, ...) won't have a pid
-- or title, and SQLite can't relax NOT NULL without rebuilding the table. The
-- contract, validated before insert and again on read, is what guarantees a
-- focus row has its fields.
--
-- STRICT makes SQLite enforce column types instead of its default "type
-- affinity", where a TEXT can quietly land in an INTEGER column.
CREATE TABLE events (
  id    INTEGER PRIMARY KEY,  -- alias for rowid; increases with insert order
  type  TEXT    NOT NULL,
  ts    INTEGER NOT NULL,     -- epoch milliseconds, UTC
  pid   INTEGER,
  app   TEXT,
  title TEXT
) STRICT;

-- Serves time-range queries and the (ts, id) keyset cursor. id is the
-- tie-breaker for events that share a millisecond.
CREATE INDEX events_ts_id ON events (ts, id);
