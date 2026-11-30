# storage

**Owns:** the SQLite database: its schema, its migrations, and every SQL query.

**May import:** `contracts`. It knows nothing about core, and the caller decides where the database file lives.

## Shape

- `EventStore` ([event-store.ts](src/event-store.ts)) is the interface core uses.
- `SqliteEventStore` is its one implementation, built on `better-sqlite3`. It never waits for another writer: a write that can't go ahead throws `StoreBusyError`.
- `HistoryMaintenance` ([history-maintenance.ts](src/history-maintenance.ts)) deletes, on a connection of its own, in small steps.
- WAL mode is on, so readers never wait for writers. You can open the file in a SQLite client while the app runs.
- `insertBatch` writes a whole batch in one transaction: all of it or none.

## Tables

| Table               | What                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `events`            | Every event, one row each. Columns a type doesn't use are NULL. No CHECK on `type`: the contract decides validity |
| `runs`              | One row per core run, for crash recovery ([ADR 7](../docs/adr/0007-durations-computed-on-read.md))                |
| `text_snapshots`    | Text that was on screen, each linked to the focus event it belongs to                                             |
| `search_index`      | Full-text index over texts and titles, kept up to date by triggers ([ADR 10](../docs/adr/0010-search-index.md))   |
| `settings`          | One JSON document and its revision                                                                                |
| `app_state`         | The pause under way, and how much deleted text is still in the index                                              |
| `pins`              | Time ranges never deleted automatically                                                                           |
| `schema_migrations` | Applied migrations and their checksums                                                                            |

## Durations

A session lasts at least 2 seconds (`MIN_SESSION_MS`). Nothing shorter is dropped from the event log, so changing the constant changes all history.

Sessions, per-app totals and rollups are all computed on read from one SQL definition of a session, with window functions. The rules are the comment at the top of [session-queries.ts](src/session-queries.ts). Read that first if a number looks wrong. Query plans: [docs/query-plans.md](../docs/query-plans.md).

## Migrations

These are numbered SQL files in [migrations/](migrations/), applied in order on startup and recorded in `schema_migrations`.

- **Forward only.** To change the schema, add the next numbered file. Never edit a migration that has shipped: the runner stores a checksum and refuses to start if one changes.
- All pending migrations run in **one transaction**. Either all of them apply or none do.
- Gaps in numbering, or a database newer than the code, both fail loudly.

## Run standalone

Tests: `pnpm test` (the `storage` project). They use real SQLite files in a temp directory.
