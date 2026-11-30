# 11. Deleting history, in a worker thread

**Status:** accepted (phase 5)

## Decisions

1. **A worker thread with its own connection** does all deleting ([history-maintenance.ts](../../storage/src/history-maintenance.ts)). better-sqlite3 is synchronous, so on the main thread a large prune would freeze the API and event writes.
2. **A worker alone isn't enough.** SQLite still has one writer at a time, and with a `busy_timeout` the main thread would wait for the lock synchronously. So core's connection never waits: a busy write is retried 5 ms later without blocking ([store-writer.ts](../../core/src/store-writer.ts)), and the worker stands aside after each small transaction while anyone waits ([write-turn.ts](../../core/src/maintenance/write-turn.ts)).
3. **History gaps.** Deleting events would let the session before them stretch over the hole. `history_gap_start` and `history_gap_end` cover it, and sessions treat them as a pause.
4. **The latest event of each pause type in a deleted range stays.** It names no app. Without it, a lock screen after the cutoff could turn into activity.
5. **The search index is merged** after deleting. Otherwise it keeps the words, and the file barely shrinks: deleting half of 282 MB left 255 MB, and 147 MB after merging. Merging rewrites the index, so after automatic pruning it waits until 5% of the text has gone. After deleting something yourself it happens at once.
6. **What you ask for goes first.** It stops a prune, and nothing stops it before everything you asked to delete is deleted.

## Rejected

| Option                               | Why not                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| FTS5's `secure-delete`               | 9 minutes for 5,000 texts. `PRAGMA secure_delete` plus merging does the job                       |
| 5,000 texts per transaction          | 4.4 s each, during which no event can be stored                                                   |
| Turning FTS5's automatic merging off | Pruning took 3 times as long, and the longest wait got worse (0.6 s)                              |
| `auto_vacuum` in a migration         | VACUUM can't run in a transaction. Done when the database is opened: 49 ms at 3 MB, 7 s at 282 MB |

## Measured

Pruning 7,500 of 15,000 texts (282 MB), while core stored an event about every 130 ms. Four runs:

|                                    | Result        |
| ---------------------------------- | ------------- |
| Duration                           | 36 to 39 s    |
| **Longest wait of an event write** | 109 to 147 ms |
| Longest the event loop was blocked | 125 to 258 ms |
| Event loop delay, 99th percentile  | 37 to 39 ms   |
| Longest read (a day's summary)     | 45 to 126 ms  |

Most of what is left is the search index merging while core stores its own titles.

Folding the log back into the file (a checkpoint) blocked the event loop for up to 0.7 s, so core's connection doesn't do it. The hourly maintenance does, and so does shutting down.
