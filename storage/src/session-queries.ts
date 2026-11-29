/*
 * DURATION RULES
 *
 * Sessions are not stored. They are derived from the event log by the SQL
 * below each time they are asked for, so a rule change never needs a data
 * migration. See docs/adr/0007.
 *
 * A session starts at a focus event and ends at the EARLIEST of:
 *   - the next focus event
 *   - idle_start, session_lock, system_suspend   (you left)
 *   - capture_stopped                            (capture stopped, cleanly or not)
 *   - capture_started                            (defensive: a run with no stop)
 *   - the query's `to` bound.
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
 * A "switch" is a session that begins straight after another session, not
 * after a pause or a restart.
 *
 * TIME RANGES
 * `from` and `to` are UTC epoch ms from the caller. The UI turns "today" into
 * local midnight → now; nothing here knows the user's timezone. Sessions are
 * clipped to [from, to). To find the session that was already running at
 * `from`, and any pause that was open, the query also reads LOOKBACK_MS of
 * events before `from`.
 */

/** How far before `from` to look for a session or pause already in progress. */
export const LOOKBACK_MS = 24 * 60 * 60 * 1000;

/** Event types that end the session before them. */
const BOUNDARY_TYPES =
  "'focus', 'idle_start', 'session_lock', 'system_suspend', 'capture_started', 'capture_stopped'";

/**
 * Every session overlapping [@from, @to), clipped to it. Parameters: @from,
 * @to, @lookback. Columns: id, app, title, start, end, is_switch.
 *
 * Step by step:
 *   ev   events in range plus the lookback, numbered in (ts, id) order. The
 *        number (pos) breaks ties between events in the same millisecond.
 *   st   for every event, the position of the latest open and close of each
 *        pause so far. A pause is open when its latest open is after its
 *        latest close.
 *   bd   only the boundary events, each marked paused or not.
 *   seq  for each boundary, when the next boundary happens (LEAD) and what
 *        came before it (LAG).
 */
export const SESSIONS_CTE = `
WITH
ev AS (
  SELECT id, type, ts, app, title, ROW_NUMBER() OVER (ORDER BY ts, id) AS pos
  FROM events
  WHERE ts >= @from - @lookback AND ts < @to
),
st AS (
  SELECT id, type, ts, app, title, pos,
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
  SELECT id, type, ts, app, title, pos,
    (COALESCE(idle_on, 0) > COALESCE(idle_off, 0)
      OR COALESCE(lock_on, 0) > COALESCE(lock_off, 0)
      OR COALESCE(sleep_on, 0) > COALESCE(sleep_off, 0)) AS paused
  FROM st
  WHERE type IN (${BOUNDARY_TYPES})
),
seq AS (
  SELECT id, type, ts, app, title, paused,
    LEAD(ts) OVER byPos AS next_ts,
    LAG(type) OVER byPos AS prior_type,
    LAG(paused) OVER byPos AS prior_paused
  FROM bd
  WINDOW byPos AS (ORDER BY pos)
),
sessions AS (
  SELECT id, app, COALESCE(title, '') AS title,
    MAX(ts, @from) AS start,
    MIN(COALESCE(next_ts, @to), @to) AS "end",
    (ts >= @from AND prior_type = 'focus' AND NOT prior_paused) AS is_switch
  FROM seq
  WHERE type = 'focus' AND NOT paused
)
`;

/** Newest first, keyset-paginated on (start, id). Extra parameters: @limit, @cursorStart, @cursorId. */
export const LIST_SESSIONS_SQL = `${SESSIONS_CTE}
SELECT id, app, title, start, "end" FROM sessions
WHERE "end" > start AND (start, id) < (@cursorStart, @cursorId)
ORDER BY start DESC, id DESC
LIMIT @limit`;

export const SESSION_TOTALS_SQL = `${SESSIONS_CTE}
SELECT
  COALESCE(SUM("end" - start), 0) AS active_ms,
  COALESCE(SUM(is_switch), 0) AS switch_count
FROM sessions WHERE "end" > start`;

/** Largest first; app name breaks ties so the order is stable between refreshes. */
export const APP_TOTALS_SQL = `${SESSIONS_CTE}
SELECT app, SUM("end" - start) AS active_ms, COUNT(*) AS session_count
FROM sessions WHERE "end" > start
GROUP BY app
ORDER BY active_ms DESC, app`;

export const LONGEST_SESSION_SQL = `${SESSIONS_CTE}
SELECT id, app, title, start, "end" FROM sessions
WHERE "end" > start
ORDER BY "end" - start DESC, start DESC
LIMIT 1`;
