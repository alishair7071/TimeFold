# core

**Owns:** the local HTTP API, the capture child process, and the path from captured event to database.

**May import:** `contracts`, `storage`. It runs with no Electron and no UI.

## Run standalone

```sh
pnpm --filter @timefold/core start -- --data-dir C:\temp\tf
```

It prints one line: `{"v":1,"type":"core-ready","apiBaseUrl":"http://127.0.0.1:PORT","token":"..."}`. Then:

```sh
curl -H "Authorization: Bearer TOKEN" http://127.0.0.1:PORT/v1/events
curl -H "Authorization: Bearer TOKEN" http://127.0.0.1:PORT/v1/status
```

Stop it with Ctrl+C, or by closing its stdin.

## Flags

| Flag               |                                                                           |
| ------------------ | ------------------------------------------------------------------------- |
| `--data-dir`       | Required. Holds the database, logs and `core.lock`.                       |
| `--capture-bin`    | Packaged capture exe. Without it, core runs capture from `capture/.venv`. |
| `--allowed-origin` | A browser origin allowed to call the API. Repeatable.                     |
| `--log-level`      | `info` by default.                                                        |

## API

|                                                         |                                                                                                                                                       |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/events?limit=&cursor=`                         | Newest first. Pass back `nextCursor` to get the next page.                                                                                            |
| `GET /v1/status`                                        | Whether capture is running, its pid, the restart count, and when the last event arrived.                                                              |
| `GET /v1/summary?from=&to=`                             | Active time, app count, switch count, per-app totals, longest session. Range at most 31 days; `to` is capped at now.                                  |
| `GET /v1/sessions?from=&to=&limit=&app=&before=&after=` | Sessions clipped to the range, newest first (oldest first with `after`). Cursors are `<startedAt>:<id>`.                                              |
| `GET /v1/sessions/:id`                                  | One session, by the id of the focus event that began it. 404 once it is gone.                                                                         |
| `POST /v1/rollups`                                      | Body `{ boundaries }`, ascending UTC ms, at most 200 over 31 days. Active time per interval.                                                          |
| `GET /v1/app-icon?app=`                                 | The program's own icon as PNG, or 204 if it has none. Takes a file name, never a path. Kept in `<data-dir>/icons` ([app-icons.ts](src/app-icons.ts)). |
| `GET /v1/search?q=&from=&to=&app=&cursor=&limit=`       | One result per session, best first. An empty `q` answers with the newest moments; one or two characters are scanned for, not indexed.                 |
| `GET /v1/snapshots/:id?q=`                              | A captured text, with the words of `q` marked.                                                                                                        |
| `GET /v1/sessions/:id/snapshot`                         | The newest text of a session.                                                                                                                         |
| `GET` / `PUT /v1/settings`                              | All settings and their revision. 409 if they changed since that revision, 400 for anything unknown or invalid.                                        |
| `POST /v1/settings/reset`                               | Back to the defaults, only when the saved settings can't be read.                                                                                     |
| `POST /v1/pause`, `POST /v1/resume`                     | Body `{ durationMs }`, null for "until resumed". The state is in `/v1/status`.                                                                        |
| `POST /v1/history/delete`                               | The last so many ms, one excluded app, or everything. Answers once none of it can be seen.                                                            |
| `GET /v1/storage`                                       | Size, limit, what it is used for, the oldest activity kept.                                                                                           |
| `GET /v1/apps`                                          | The apps used in the last 90 days.                                                                                                                    |
| `GET /v1/stream`                                        | Server-Sent Events: `changed` with a time range after each stored batch.                                                                              |

Every request needs `Authorization: Bearer <token>`. The `Host` header must be exactly `127.0.0.1:PORT`, and any `Origin` must be on the allowlist.

## Things to know

- **stdout carries the handshake line and nothing else.** Logs go to `<data-dir>/logs/core.N.log` and stderr.
- **Closing stdin is the shutdown signal**, because on Windows `kill()` gives no chance to clean up. See [shutdown.ts](src/shutdown.ts).
- **One core per data directory.** A second one exits with a message naming the first ([data-dir-lock.ts](src/data-dir-lock.ts)).
- **Capture is restarted when it dies**, with backoff. Core gives up after more than 5 crashes in a minute.
- **Core brackets every capture process** with `capture_started` and `capture_stopped` events, so a dead capture ends the open session at once.
- **Writes are batched** ([event-batcher.ts](src/event-batcher.ts)): every 500 events or 2 s (500 ms while the UI is listening), and on shutdown. A failed batch is retried once, then logged as lost with its size.
- **Deleting happens in a worker thread** ([maintenance/](src/maintenance/)), on startup, hourly and when you ask. Core's own writes go first. See [ADR 11](../docs/adr/0011-deleting-history-in-a-worker-thread.md).
- **Settings, exclusions and pauses**: [ADR 12](../docs/adr/0012-settings-and-the-control-channel.md). [event-gate.ts](src/event-gate.ts) has the last word on what is stored.
- **Rollups of past intervals are cached** ([rollup-service.ts](src/rollup-service.ts)), and forgotten when an event dated inside or before them is stored. Deleting history clears the cache.
- **Streams end before the server closes** on shutdown, or the server would wait for them forever. See [ADR 8](../docs/adr/0008-rollups-and-change-stream.md).
- **Each run is recorded** in storage's `runs` table and refreshed every 30 s ([run-heartbeat.ts](src/run-heartbeat.ts)). If core is killed, the next start writes the missing `capture_stopped`. See [ADR 7](../docs/adr/0007-durations-computed-on-read.md).
