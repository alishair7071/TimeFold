import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/** One character is a search. Less than that is an empty box, which shows everything. */
export const MIN_SEARCH_CHARS = 1;

/**
 * The search index is built on three-character pieces, so it can't find
 * anything shorter. One or two characters are scanned for instead: slower, but
 * only over the newest rows. See storage/src/search-queries.ts.
 */
export const INDEX_MIN_CHARS = 3;

/** Query string of `GET /v1/search`. No `from`/`to` means any time. */
export const SearchQuery = z
  .strictObject({
    q: z.string().max(200),
    from: z.coerce.number().pipe(EpochMs).optional(),
    to: z.coerce.number().pipe(EpochMs).optional(),
    /** Executable file name. */
    app: z.string().min(1).max(260).optional(),
    cursor: z.string().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(30),
  })
  .superRefine(({ from, to }, ctx) => {
    if (from !== undefined && to !== undefined && to <= from) {
      ctx.addIssue({ code: "custom", path: ["to"], message: "`to` must be after `from`" });
    }
  });
export type SearchQuery = z.infer<typeof SearchQuery>;

/** Text with the matched parts, as [start, end) offsets in JavaScript string units. */
export const MatchedText = z.strictObject({
  text: z.string(),
  matches: z.array(z.tuple([z.int().nonnegative(), z.int().positive()])),
});
export type MatchedText = z.infer<typeof MatchedText>;

export const SearchResult = z.strictObject({
  /** The focus event the matches belong to: one result per session. */
  focusEventId: z.int().positive(),
  app: z.string().nullable(),
  title: MatchedText,
  /** Null when only a title matched. */
  snippet: MatchedText.nullable(),
  /** The best match's moment: where "Show in timeline" goes. */
  ts: EpochMs,
  /** Captures and titles of this session that match. */
  matchCount: z.int().positive(),
  snapshotId: z.int().positive().nullable(),
  /**
   * Null for text read during a stretch that turned out to be idle: the text is
   * still findable, but the time isn't counted as a session.
   */
  session: z.strictObject({ start: EpochMs, end: EpochMs.nullable() }).nullable(),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const SearchResponse = z.strictObject({
  /** Best first. */
  results: z.array(SearchResult),
  nextCursor: z.string().nullable(),
  /** Words that were too short to search for. */
  ignoredTerms: z.array(z.string()),
  /** The words are so common that only the newest matches were ranked. */
  capped: z.boolean(),
});
export type SearchResponse = z.infer<typeof SearchResponse>;

/** A captured text. Body of `GET /v1/snapshots/:id`. */
export const SnapshotResponse = z.strictObject({
  id: z.int().positive(),
  focusEventId: z.int().positive(),
  ts: EpochMs,
  app: z.string().nullable(),
  title: z.string(),
  content: MatchedText,
  truncated: z.boolean(),
});
export type SnapshotResponse = z.infer<typeof SnapshotResponse>;

/** Query string of `GET /v1/snapshots/:id`: the words to mark, if any. */
export const SnapshotQuery = z.strictObject({ q: z.string().max(200).optional() });

/**
 * Body of `GET /v1/sessions/:id/snapshot`, where the id is the session's.
 *
 * `fromEarlierVisit`: text that hasn't changed isn't stored twice, so a return
 * to the same page shows the text captured on an earlier visit, and says so.
 */
export const SessionSnapshotResponse = z.strictObject({
  snapshot: SnapshotResponse.nullable(),
  fromEarlierVisit: z.boolean(),
});
export type SessionSnapshotResponse = z.infer<typeof SessionSnapshotResponse>;
