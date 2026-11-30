/*
 * Full-text search. The index holds two kinds of row, told apart by id alone:
 * window titles (event ids) and captured texts (ids above FIRST_SNAPSHOT_ID).
 * See migration 004.
 *
 * Nothing here decides what a session is. Results carry the focus event they
 * belong to, and its session comes from session-queries.ts.
 */

/** Snapshot ids are above this, event ids below. Must match migration 004. */
export const FIRST_SNAPSHOT_ID = 2 ** 40;

/**
 * Ranking every match of a very common word ("the") is slow and pointless, so
 * only the newest matches of each kind are ranked. Rare words never reach this.
 */
export const MAX_TEXT_CANDIDATES = 2_000;
export const MAX_TITLE_CANDIDATES = 500;

/**
 * Matching captured texts, newest first. Parameters: @match, @from, @to,
 * @anyApp, @app, @limit.
 *
 * Ids grow with time, so the time range becomes an id range the index can skip
 * by; the exact `ts` check then settles the edges.
 */
export const TEXT_MATCHES_SQL = `
SELECT t.id, t.focus_event_id AS focusEventId, t.ts, t.app, bm25(search_index, 2.0, 1.0) AS rank
FROM search_index JOIN text_snapshots AS t ON t.id = search_index.rowid
WHERE search_index MATCH @match
  AND search_index.rowid BETWEEN
    COALESCE((SELECT MIN(id) FROM text_snapshots WHERE ts >= @from AND ts < @to), 1)
    AND COALESCE((SELECT MAX(id) FROM text_snapshots WHERE ts >= @from AND ts < @to), 0)
  AND t.ts >= @from AND t.ts < @to
  AND (@anyApp = 1 OR t.app IS @app)
ORDER BY search_index.rowid DESC
LIMIT @limit`;

/** Matching window titles, newest first. A title belongs to the focus before it. */
export const TITLE_MATCHES_SQL = `
SELECT e.id, e.ts, e.app, bm25(search_index, 2.0, 1.0) AS rank,
  CASE e.type WHEN 'focus' THEN e.id ELSE (
    SELECT f.id FROM events AS f
    WHERE f.type = 'focus' AND f.ts <= e.ts ORDER BY f.ts DESC, f.id DESC LIMIT 1
  ) END AS focusEventId
FROM search_index JOIN events AS e ON e.id = search_index.rowid
WHERE search_index MATCH @match
  AND search_index.rowid < ${String(FIRST_SNAPSHOT_ID)}
  AND e.ts >= @from AND e.ts < @to
  AND (@anyApp = 1 OR e.app IS @app)
ORDER BY search_index.rowid DESC
LIMIT @limit`;

/** Marks around matches. Control characters, which captured text never contains. */
export const MARK_START = "\u0002";
export const MARK_END = "\u0003";

/**
 * One indexed row with its matches marked. Parameters: @match, @id.
 *
 * The CAST matters: better-sqlite3 binds JavaScript numbers as REAL, and FTS5
 * silently ignores a REAL rowid constraint, returning the first match instead.
 */
export const MARKED_ROW_SQL = `
SELECT highlight(search_index, 0, '${MARK_START}', '${MARK_END}') AS title,
  highlight(search_index, 1, '${MARK_START}', '${MARK_END}') AS body
FROM search_index WHERE search_index MATCH @match AND search_index.rowid = CAST(@id AS INTEGER)`;

/** The newest text of a session: linked to its focus event. Parameters: @focusEventId. */
export const SESSION_SNAPSHOT_SQL = `
SELECT * FROM text_snapshots WHERE focus_event_id = @focusEventId ORDER BY ts DESC LIMIT 1`;

/**
 * The newest text of the same page before a moment. Parameters: @app, @title,
 * @since, @before.
 */
export const EARLIER_SNAPSHOT_SQL = `
SELECT * FROM text_snapshots
WHERE ts >= @since AND ts < @before AND app IS @app AND title = @title
ORDER BY ts DESC LIMIT 1`;
