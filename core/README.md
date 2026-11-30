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
| `POST /v1/rollups`                                      | Body `{ boundaries }`, ascending UTC ms, at most 200 over 31 days. Active time per interval.                                                          |
| `GET /v1/app-icon?app=`                                 | The program's own icon as PNG, or 204 if it has none. Takes a file name, never a path. Kept in `<data-dir>/icons` ([app-icons.ts](src/app-icons.ts)). |
| `GET /v1/search?q=&from=&to=&app=&cursor=&limit=`       | One result per session, best first. At least three characters of a word.                                                                              |
| `GET /v1/snapshots/:id?q=`                              | A captured text, with the words of `q` marked.                                                                                                        |
| `GET /v1/sessions/:id/snapshot`                         | The newest text of a session.                                                                                                                         |
| `GET` / `POST /v1/text-reading`                         | Whether reading text is paused, and the switch.                                                                                                       |
| `GET /v1/stream`                                        | Server-Sent Events: `changed` with a time range after each stored batch.                                                                              |

Every request needs `Authorization: Bearer <token>`. The `Host` header must be exactly `127.0.0.1:PORT`, and any `Origin` must be on the allowlist.

## Things to know

- **stdout carries the handshake line and nothing else.** Logs go to `<data-dir>/logs/core.N.log` and stderr.
- **Closing stdin is the shutdown signal**, because on Windows `kill()` gives no chance to clean up. See [shutdown.ts](src/shutdown.ts).
- **One core per data directory.** A second one exits with a message naming the first ([data-dir-lock.ts](src/data-dir-lock.ts)).
- **Capture is restarted when it dies**, with backoff. Core gives up after more than 5 crashes in a minute.
- **Core brackets every capture process** with `capture_started` and `capture_stopped` events, so a dead capture ends the open session at once.
- **Writes are batched** ([event-batcher.ts](src/event-batcher.ts)): every 500 events or 2 s (500 ms while the UI is listening), and on shutdown. A failed batch is retried once, then logged as lost with its size.
- **Rollups of past intervals are cached** ([rollup-service.ts](src/rollup-service.ts)), and forgotten when an event dated inside or before them is stored. Retention (phase 6) must clear the cache.
- **Streams end before the server closes** on shutdown, or the server would wait for them forever. See [ADR 8](../docs/adr/0008-rollups-and-change-stream.md).
- **Each run is recorded** in storage's `runs` table and refreshed every 30 s ([run-heartbeat.ts](src/run-heartbeat.ts)). If core is killed, the next start writes the missing `capture_stopped`. See [ADR 7](../docs/adr/0007-durations-computed-on-read.md).
