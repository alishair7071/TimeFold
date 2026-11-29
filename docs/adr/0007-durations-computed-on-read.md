# 7. Durations are computed on read from the event log

**Status:** accepted (phase 2)

## Context

Home shows how long you spent in each app. That time has to exclude idle time, locked time, sleep, and any stretch when capture wasn't running, including when the app died without a clean stop (Task Manager, power cut, a Windows shutdown that kills it).

There are two places that knowledge could live.

| Option                                                                                                                        | Good                                                                                                                                                          | Bad                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Compute sessions on read**: one SQL query over the `events` table, using window functions (`LEAD`, `LAG`, running `MAX`) | One source of truth. A rule change (say, a different idle rule) applies to all history at once, with no migration. Easy to test: insert events, check numbers | Every Home refresh re-runs the query. Fine at today's volumes (thousands of rows a day), and ranges are capped at 31 days                                                 |
| **B. A `sessions` table that core keeps up to date** as events arrive                                                         | Reads are trivial                                                                                                                                             | Two copies of the truth that can disagree. Core needs a state machine that survives restarts. A rule change means rewriting the table. A crash mid-update leaves it wrong |

## Decision

**A.** The rules and the SQL are in [storage/src/session-queries.ts](../../storage/src/session-queries.ts), with the rules written as the comment at the top. [storage/test/session-queries.test.ts](../../storage/test/session-queries.test.ts) checks a hand-built morning against exact expected durations.

## A crash looks exactly like a clean stop

A session ends at `capture_stopped`, which core writes whenever capture exits. But if core itself dies, nothing writes it, and the last session would run until the next start: a PC shut down at 18:00 and started at 09:00 would show a 15-hour session.

Three ways to fix that:

| Option                                      | Why not / why                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heartbeat **rows** in `events` every 30 s   | About 2,900 rows a day of noise in the event log, and a special case in the query ("end at the last heartbeat before a restart")                                                                                                                                                                                                  |
| Catch Windows shutdown only (WM_ENDSESSION) | Misses power cuts and Task Manager                                                                                                                                                                                                                                                                                                |
| **A `runs` table** (chosen)                 | One row per core run: `started_at`, `last_alive_at`, `stopped_at`. Core refreshes `last_alive_at` every 30 s with an UPDATE, not an INSERT. On the next start, any run with `stopped_at` NULL gets the `capture_stopped` event it never wrote, at its last sign of life: the later of `last_alive_at` and its newest stored event |

After recovery, the event log of a crashed run is indistinguishable from a clean one, so the query has a single rule and no special case. The cost: a crash's end time can be up to 30 s early (the gap between heartbeats), unless an event was stored after the last heartbeat.

## Consequences

- `capture_started` and `capture_stopped` are written by core, not capture. They are part of the stored event model but not the capture protocol.
- `capture_started` closes every pause (idle, lock, sleep): a new capture process starts with a clean slate, and capture reports "locked" itself at startup if the session is locked.
- Capture re-sends a focus event after every idle_end, unlock and resume, so time only resumes from an explicit statement of which window is in front.
- Write batching (2 s) means a hard kill can lose up to 2 s of events. The database is never damaged, because a batch commits completely or not at all.
