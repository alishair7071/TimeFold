# 10. One trigram index over text and titles

**Status:** accepted (phase 4)

## Decisions

1. **FTS5 with the trigram tokenizer.** It finds any part of a word, in any language, from three characters up.
2. **What the index can't hold is scanned for.** One or two characters, and the empty search, never reach FTS5: the newest rows are walked with LIKE until the page is full ([search-queries.ts](../../storage/src/search-queries.ts)). The empty search matches everything, so Search shows the newest moments before you type. Next to a longer word a short one is still ignored, and the UI says so. (Amended: until December 2026 a search under three characters was refused with 400.)
3. **The index stores no text** (external content). Text lives once, in `text_snapshots`. Snapshot ids start at 2^40, so an id alone says whether a row is a text or a title, and each is found by primary key.
4. **Grouped by session.** A result is a focus event, and its session comes from `SESSIONS_CTE`: there is still one definition of a session. Text read during a stretch that turned out to be idle stays findable as a moment without a session.
5. **Nothing typed reaches FTS5 as syntax.** Every word becomes a quoted string. A scan escapes the same text for LIKE, so `%` and `_` are plain characters too.
6. **Very common words rank only the newest 2,500 matches.** Ranking all took over 300 ms for two common words on a month of data.
7. **Snippets are made in core.** FTS5's `snippet()` allows 64 tokens, and a trigram token is one character step: about 69 characters, cut mid-word.

## A trap worth knowing

better-sqlite3 binds JavaScript numbers as REAL, and FTS5 **silently ignores** `rowid = 3.0`. It returns the first match instead. Hence `CAST(@id AS INTEGER)` in `search-queries.ts`.

## Measured

On a synthetic month: 15,000 texts of 5,000 characters, 45,000 titles, 282 MB in all. Over HTTP, warm:

| Search                            | Time          |
| --------------------------------- | ------------- |
| A rare word or phrase             | 10 to 37 ms   |
| "the"                             | 86 to 152 ms  |
| "the settings" (two common words) | 172 to 255 ms |

That is **9.4 MB a day** at 500 texts of 5,000 characters and 1,500 titles. Visible text is usually shorter: test pages gave 400 to 600 characters. Replace this with real numbers once there are some.

**Memory.** The reader process takes about 37 MB. In Chrome, one short run grew by 27 MB, another by about nothing, and a page with 24,000 elements by 87 MB, without a control run. In VS Code, a control run that was never read grew more than the one that was.
