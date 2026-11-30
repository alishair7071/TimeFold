/*
 * DURATION RULES
 *
 * Sessions are not stored. They are derived from the event log by the SQL
 * below each time they are asked for, so a rule change never needs a data
 * migration. See docs/adr/0007. This is the ONLY definition of a session:
 * the list, the summary and the rollups are all built on SESSIONS_CTE.
 *
 * A session starts at a focus event and ends at the EARLIEST of:
 *   - the next focus event
 *   - idle_start, session_lock, system_suspend   (you left)
 *   - capture_stopped                            (capture stopped, cleanly or not)
 *   - capture_started                            (defensive: a run with no stop)
 *   - the query's `to` bound.
 *
 * A session shorter than MIN_SESSION_MS is not a session: passing through a
 * window on the way to another is not using it. Its time is counted nowhere,
 * it is no window switch, and nothing is dropped from the event log, so the
 * threshold can change and all history follows. The REAL length counts, not the
 * clipped one, or a session crossing midnight could lose its shorter side.
 *
 * A focus event that happens while a pause is open (idle, locked or asleep)
 * starts nothing. Example: the lock screen (LockApp.exe) takes focus right
 * after you lock. Pauses close on idle_end / session_unlock / system_resume,
 * and capture_started closes all three, because a fresh capture process knows
 * nothing about the old one's state.
 *
 * Time resumes only through a new focus event: capture re-sends one after every
 * idle_end, session_unlock and system_resume, naming whatever window is in
 * front at that moment. So "resume only if the same window is still in front"
 * needs no special case here.
 *
 * A crashed run looks exactly like a clean stop: on the next start, core writes
 * the missing capture_stopped at the dead run's last sign of life (runs table).
 *
 * title_change never ends a session: same window, new title.
 *
 * A "switch" is a session that begins straight after another one, not after a
 * pause or a restart. Coming back to the same app and title after a visit too
 * short to count is not a switch: nothing that counts was in between.
 *
 * TIME RANGES
 * `from` and `to` are UTC epoch ms from the caller. Nothing here knows the
 * user's timezone. Each session has two pairs of times:
 *   start, end              clipped to [from, to): this range's share of it
 *   started_at, ended_at    the real ones; ended_at is NULL while it is open
 * @asOf is the current time, for the length so far of a session still open.
 *
 * WHERE READING STARTS
 * At the last focus before `from`, however long ago: that focus may be the
 * session still running at `from`. Pauses open before that focus matter too,
 * so the latest event of each pause type before it is carried in. There is no
 * fixed lookback window. (Phase 2 had one, 24 h, and a popup during a
 * weekend away counted as hours of activity.)
 */

/** Shorter than this is passing through, not a session. Change it and all history follows. */
export const MIN_SESSION_MS = 2_000;

/** Must match the events_boundary index in migration 003, word for word. */
const SESSION_TYPES =
  "'focus', 'idle_start', 'idle_end', 'session_lock', 'session_unlock', 'system_suspend', 'system_resume', 'capture_started', 'capture_stopped'";

/** Event types that end the session before them. */
const BOUNDARY_TYPES =
  "'focus', 'idle_start', 'session_lock', 'system_suspend', 'capture_started', 'capture_stopped'";

/**
 * Every session overlapping [@from, @to), clipped to it. Columns: id, app,
 * title, start, end, started_at, ended_at, follows, is_switch. Parameters: @from,
 * @to, @asOf.
 *
 * Step by step:
 *   lo   where reading starts (see above).
 *   ev   the events, numbered in (ts, id) order. The number (pos) breaks ties
 *        between events in the same millisecond.
 *   st   for every event, the position of the latest open and close of each
 *        pause so far. A pause is open when its latest open is after its
 *        latest close.
 *   bd   only the boundary events, each marked paused or not.
 *   seq  for each boundary, when the next one happens (LEAD), and its stretch:
 *        a number that goes up at every pause, so two sessions in the same
 *        stretch have no pause between them.
 *   kept the sessions long enough to count, and what came before each.
 *
 * App and title are joined at the end, so the sorts carry only small rows.
 */
export const SESSIONS_CTE = `
WITH
lo(ts) AS MATERIALIZED (
  SELECT COALESCE((SELECT MAX(ts) FROM events WHERE type = 'focus' AND ts < @from), @from)
),
pause_type(type) AS (
  VALUES ('idle_start'), ('idle_end'), ('session_lock'), ('session_unlock'),
         ('system_suspend'), ('system_resume'), ('capture_started')
),
ev AS MATERIALIZED (
  SELECT id, type, ts, ROW_NUMBER() OVER (ORDER BY ts, id) AS pos
  FROM (
    SELECT e.id, e.type, e.ts FROM events AS e INDEXED BY events_boundary
    WHERE e.ts >= (SELECT ts FROM lo) AND e.ts < @to AND e.type IN (${SESSION_TYPES})
    UNION ALL
    SELECT e.id, e.type, e.ts FROM pause_type JOIN events AS e ON e.id = (
      SELECT x.id FROM events AS x
      WHERE x.type = pause_type.type AND x.ts < (SELECT ts FROM lo)
      ORDER BY x.ts DESC, x.id DESC LIMIT 1
    )
  )
),
st AS (
  SELECT id, type, ts, pos,
    MAX(CASE WHEN type = 'idle_start' THEN pos END) OVER upto AS idle_on,
    MAX(CASE WHEN type IN ('idle_end', 'capture_started') THEN pos END) OVER upto AS idle_off,
    MAX(CASE WHEN type = 'session_lock' THEN pos END) OVER upto AS lock_on,
    MAX(CASE WHEN type IN ('session_unlock', 'capture_started') THEN pos END) OVER upto AS lock_off,
    MAX(CASE WHEN type = 'system_suspend' THEN pos END) OVER upto AS sleep_on,
    MAX(CASE WHEN type IN ('system_resume', 'capture_started') THEN pos END) OVER upto AS sleep_off
  FROM ev
  WINDOW upto AS (ORDER BY pos ROWS UNBOUNDED PRECEDING)
),
bd AS (
  SELECT id, type, ts, pos,
    (COALESCE(idle_on, 0) > COALESCE(idle_off, 0)
      OR COALESCE(lock_on, 0) > COALESCE(lock_off, 0)
      OR COALESCE(sleep_on, 0) > COALESCE(sleep_off, 0)) AS paused
  FROM st
  WHERE type IN (${BOUNDARY_TYPES})
),
seq AS (
  SELECT id, type, ts, pos, paused,
    LEAD(ts) OVER by_pos AS next_ts,
    SUM(type <> 'focus' OR paused) OVER by_pos AS stretch
  FROM bd
  WINDOW by_pos AS (ORDER BY pos)
),
after_to(ts) AS MATERIALIZED (
  SELECT e.ts FROM events AS e INDEXED BY events_boundary
  WHERE e.ts >= @to AND e.type IN (${SESSION_TYPES}) AND e.type IN (${BOUNDARY_TYPES})
  ORDER BY e.ts LIMIT 1
),
real AS (
  SELECT id, ts AS started_at, pos, stretch,
    COALESCE(next_ts, (SELECT ts FROM after_to)) AS ended_at
  FROM seq
  WHERE type = 'focus' AND NOT paused
),
kept AS (
  SELECT r.id, r.started_at, r.ended_at, e.app, COALESCE(e.title, '') AS title,
    COALESCE(LAG(r.stretch) OVER by_pos = r.stretch, 0) AS follows,
    LAG(r.ended_at) OVER by_pos = r.started_at AS touches,
    (LAG(e.app) OVER by_pos IS e.app AND LAG(e.title) OVER by_pos IS e.title) AS same_page
  FROM real AS r JOIN events AS e ON e.id = r.id
  WHERE COALESCE(r.ended_at, @asOf) - r.started_at >= ${String(MIN_SESSION_MS)}
  WINDOW by_pos AS (ORDER BY r.pos)
),
sessions AS (
  SELECT id, app, title,
    MAX(started_at, @from) AS start,
    MIN(COALESCE(ended_at, @to), @to) AS "end",
    started_at, ended_at, follows,
    (started_at >= @from AND follows AND (touches OR NOT same_page)) AS is_switch
  FROM kept
  WHERE MIN(COALESCE(ended_at, @to), @to) > MAX(started_at, @from)
)
`;

/**
 * The app filter comes after sessions are computed. Filtering events first
 * would let a session run on through every other app to its own app's next
 * focus.
 */
const APP_FILTER = "(@anyApp = 1 OR app IS @app)";

const SESSION_COLUMNS = `id, app, title, start, "end", started_at, ended_at, follows`;

/** Newest first, strictly before the cursor. */
export const SESSIONS_BEFORE_SQL = `${SESSIONS_CTE}
SELECT ${SESSION_COLUMNS} FROM sessions
WHERE ${APP_FILTER} AND (started_at, id) < (@cursorTs, @cursorId)
ORDER BY started_at DESC, id DESC
LIMIT @limit`;

/** Oldest first, strictly after the cursor. */
export const SESSIONS_AFTER_SQL = `${SESSIONS_CTE}
SELECT ${SESSION_COLUMNS} FROM sessions
WHERE ${APP_FILTER} AND (started_at, id) > (@cursorTs, @cursorId)
ORDER BY started_at, id
LIMIT @limit`;

/**
 * The whole summary in one statement, so the sessions are computed once:
 * one 'total' row, one 'app' row per app (largest first; the name breaks ties
 * so the order is stable between refreshes), and at most one 'longest' row.
 */
export const SUMMARY_SQL = `${SESSIONS_CTE},
s AS MATERIALIZED (SELECT * FROM sessions)
SELECT * FROM (
  SELECT 'total' AS kind, SUM("end" - start) AS ms, SUM(is_switch) AS n,
    NULL AS id, NULL AS app, NULL AS title, NULL AS start, NULL AS "end",
    NULL AS started_at, NULL AS ended_at, NULL AS follows
  FROM s
  UNION ALL
  SELECT 'app', SUM("end" - start), COUNT(*), NULL, app, NULL, NULL, NULL, NULL, NULL, NULL
  FROM s GROUP BY app
  UNION ALL
  SELECT * FROM (
    SELECT 'longest', "end" - start, 1, ${SESSION_COLUMNS}
    FROM s ORDER BY "end" - start DESC, start DESC LIMIT 1
  )
)
ORDER BY kind, ms DESC, app`;

/**
 * Active time per app for each interval between consecutive @boundaries (a
 * JSON array of UTC ms). Sessions crossing a boundary are split by exact
 * overlap. @from and @to must be the first and last boundary.
 */
export const ROLLUP_SQL = `${SESSIONS_CTE},
intervals AS MATERIALIZED (
  SELECT key AS i, value AS lo, LEAD(value) OVER (ORDER BY key) AS hi FROM json_each(@boundaries)
),
s AS MATERIALIZED (SELECT app, start, "end" FROM sessions)
SELECT i, app, SUM(MIN("end", hi) - MAX(start, lo)) AS ms, COUNT(*) AS n
FROM intervals CROSS JOIN s ON s.start < hi AND s."end" > lo
WHERE hi IS NOT NULL
GROUP BY i, app
ORDER BY i, ms DESC, app`;
