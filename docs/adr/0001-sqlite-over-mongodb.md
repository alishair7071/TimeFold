# 1. SQLite over MongoDB

**Status:** accepted (phase 1)

## Context

TimeFold stores everything on the user's machine. There is no server. The data is append-heavy: one row per window switch now, and soon OCR text and frame references. The main query is "events in this time range, matching these filters, newest first".

MongoDB was the familiar choice.

## Decision

Use SQLite through `better-sqlite3`, behind storage's `EventStore` interface.

## Why

- **Nothing to run.** SQLite is a library and the database is one file. MongoDB is a server process: bundling it in a desktop installer means starting, supervising and upgrading a second daemon, and 100+ MB of disk.
- **Full-text search is built in.** FTS5 (phase 2) gives ranked text search over OCR output with no extra service. MongoDB's text indexes are weaker for this.
- **The queries are relational.** Time ranges, an index on `(ts, id)`, keyset pagination and joins to FTS tables are SQL's home ground.
- **You can open it yourself.** With WAL mode, any SQLite client can read the live database while the app runs.

## Consequences

- One writer at a time. That suits us, since only core writes. The PID lockfile guarantees one core per data directory.
- Schema changes go through numbered migrations, which has to be right from day one (see storage/README.md).
- MongoDB still makes sense later for an optional sync or account service, which would be a separate server project.
