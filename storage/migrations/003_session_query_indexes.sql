-- Phase 3: indexes for the session query.

-- "The latest event of this type before time X": how the session query finds
-- the last focus, and the pause state before it, without reading history.
CREATE INDEX events_type_ts ON events (type, ts);

-- Only the event types sessions are computed from. A busy day is mostly
-- title_change rows, and this index lets the query skip them entirely.
--
-- A partial index is usable only when the query repeats this condition. The
-- same list is SESSION_TYPES in src/session-queries.ts; the query names this
-- index (INDEXED BY), so if the two ever differ it fails loudly, not slowly.
CREATE INDEX events_boundary ON events (ts, id)
  WHERE type IN ('focus', 'idle_start', 'idle_end', 'session_lock', 'session_unlock', 'system_suspend', 'system_resume', 'capture_started', 'capture_stopped');
