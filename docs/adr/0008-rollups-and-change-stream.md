# 8. Rollups by explicit boundaries, and a change stream that carries no data

**Status:** accepted (phase 3)

## Context

The Timeline and the hour chart need activity per local hour and per local day, and the Timeline should show a window switch within about two seconds. Core doesn't know the user's timezone, and shouldn't.

## Decision 1: the UI sends boundaries

`POST /v1/rollups` takes a list of UTC instants and returns one result per interval between them. The UI decides where local hours and midnights are, so a 23- or 25-hour day simply has fewer or more boundaries.

| Alternative                            | Why not                                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| Core groups by hour, given an offset   | One offset is wrong on the days the clocks change, and for any range that spans a change |
| Core groups by hour, given a zone name | Works, but then core has a timezone, and two places can disagree about "today"           |

## Decision 2: cache intervals that are over, forget them when a late event arrives

An interval is cached once its end is in the past. "Over" is not "final", though: `idle_start` is dated at the last input, and after a sleep that can be yesterday. So every stored batch drops the cached intervals that end after its earliest event.

This needs no timezone, unlike "cache everything before today". **Phase 6 retention must call `RollupService.clear()` when it deletes data.**

## Decision 3: the stream says only that something changed

`GET /v1/stream` sends `changed` with a time range, and the UI re-fetches what it shows.

| Alternative                  | Why not                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Send the new sessions        | A second way to compute what is on screen. A backdated event changes sessions already sent                                |
| WebSocket                    | Two-way, and needs a library. The stream only goes one way                                                                |
| `EventSource` in the browser | Can't send an Authorization header, and a token in the query string ends up in logs. So: `fetch()` and a `ReadableStream` |

## Consequences

- While a stream is open, core writes batches every 500 ms instead of 2 s.
- Core ends the streams before it closes the server on shutdown. `server.close()` waits for open responses, and these never finish on their own.
- Sessions, summaries and rollups all use `SESSIONS_CTE`, so the hours add up to the day exactly.
- Ranges stay at most 31 days. The 60-day picker asks for 10 days at a time, because each query blocks core while it runs.
