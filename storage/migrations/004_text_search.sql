-- Phase 4: text that was on screen, and full-text search over it and over titles.

-- Ids start at 2^40, far above any event id, so one number says which table it
-- belongs to. The search index below uses these ids directly; see search_source.
-- AUTOINCREMENT also means an id is never reused after a row is deleted.
--
-- `text` is the last column on purpose: reading the others never has to walk
-- through up to 30,000 characters.
CREATE TABLE text_snapshots (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  ts             INTEGER NOT NULL,   -- epoch ms, UTC
  focus_event_id INTEGER NOT NULL REFERENCES events (id),
  pid            INTEGER NOT NULL,
  app            TEXT,
  text_hash      TEXT    NOT NULL,
  char_count     INTEGER NOT NULL,
  truncated      INTEGER NOT NULL CHECK (truncated IN (0, 1)),
  title          TEXT    NOT NULL,
  text           TEXT    NOT NULL
) STRICT;

INSERT INTO sqlite_sequence (name, seq) VALUES ('text_snapshots', 1099511627776);

CREATE INDEX text_snapshots_ts ON text_snapshots (ts);
CREATE INDEX text_snapshots_focus ON text_snapshots (focus_event_id, ts);

-- Every searchable row, in one shape: captured text, and window titles. Exactly
-- the rows the triggers below index, or FTS5 reports the index as corrupt. The
-- index stores no copy of the text; it reads it from here (external content).
-- Both halves are looked up by primary key because the ids don't overlap.
CREATE VIEW search_source AS
  SELECT id, title, text AS body FROM text_snapshots
  UNION ALL
  SELECT id, title, NULL FROM events
  WHERE type IN ('focus', 'title_change') AND title IS NOT NULL AND title <> '';

-- trigram: finds any part of a word, in any language, from three characters up.
CREATE VIRTUAL TABLE search_index USING fts5(
  title, body,
  content = 'search_source', content_rowid = 'id',
  tokenize = 'trigram'
);

CREATE TRIGGER text_snapshots_indexed AFTER INSERT ON text_snapshots BEGIN
  INSERT INTO search_index (rowid, title, body) VALUES (new.id, new.title, new.text);
END;

CREATE TRIGGER text_snapshots_unindexed AFTER DELETE ON text_snapshots BEGIN
  INSERT INTO search_index (search_index, rowid, title, body)
  VALUES ('delete', old.id, old.title, old.text);
END;

CREATE TRIGGER event_titles_indexed AFTER INSERT ON events
WHEN new.type IN ('focus', 'title_change') AND new.title IS NOT NULL AND new.title <> ''
BEGIN
  INSERT INTO search_index (rowid, title, body) VALUES (new.id, new.title, NULL);
END;

CREATE TRIGGER event_titles_unindexed AFTER DELETE ON events
WHEN old.type IN ('focus', 'title_change') AND old.title IS NOT NULL AND old.title <> ''
BEGIN
  INSERT INTO search_index (search_index, rowid, title, body)
  VALUES ('delete', old.id, old.title, NULL);
END;

-- The history recorded before this migration becomes searchable by title.
INSERT INTO search_index (rowid, title, body)
SELECT id, title, NULL FROM events
WHERE type IN ('focus', 'title_change') AND title IS NOT NULL AND title <> '';
