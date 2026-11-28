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

|                                 |                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /v1/events?limit=&cursor=` | Newest first. Pass back `nextCursor` to get the next page.                               |
| `GET /v1/status`                | Whether capture is running, its pid, the restart count, and when the last event arrived. |

Every request needs `Authorization: Bearer <token>`. The `Host` header must be exactly `127.0.0.1:PORT`, and any `Origin` must be on the allowlist.

## Things to know

- **stdout carries the handshake line and nothing else.** Logs go to `<data-dir>/logs/core.N.log` and stderr.
- **Closing stdin is the shutdown signal**, because on Windows `kill()` gives no chance to clean up. See [shutdown.ts](src/shutdown.ts).
- **One core per data directory.** A second one exits with a message naming the first ([data-dir-lock.ts](src/data-dir-lock.ts)).
- **Capture is restarted when it dies**, with backoff. Core gives up after more than 5 crashes in a minute.
