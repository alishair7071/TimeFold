# storage

**Owns:** the SQLite database: its schema, its migrations, and every SQL query.

**May import:** `contracts`. It knows nothing about core, and the caller decides where the database file lives.

## Shape

- `EventStore` ([event-store.ts](src/event-store.ts)) is the interface core uses.
- `SqliteEventStore` is its one implementation, built on `better-sqlite3`.
- WAL mode is on, so readers never wait for writers. You can open the file in a SQLite client while the app runs.

## Migrations

These are numbered SQL files in [migrations/](migrations/), applied in order on startup and recorded in `schema_migrations`.

- **Forward only.** To change the schema, add `002_something.sql`. Never edit a migration that has shipped: the runner stores a checksum and refuses to start if one changes.
- All pending migrations run in **one transaction**. Either all of them apply or none do.
- Gaps in numbering, or a database newer than the code, both fail loudly.

## Run standalone

Tests: `pnpm test` (the `storage` project). They use real SQLite files in a temp directory.
