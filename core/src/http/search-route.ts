import {
  MIN_SEARCH_CHARS,
  SearchQuery,
  type SearchResponse,
  type SearchResult,
} from "@timefold/contracts";
import type { EventStore, SearchHit } from "@timefold/storage";
import type { FastifyInstance } from "fastify";
import { toMatchedText, toSnippet } from "../matched-text.js";
import { parseSearch } from "../search-query-parser.js";

/** `GET /v1/search?q=&from=&to=&app=&cursor=&limit=`: one result per session, best first. */
export function registerSearchRoute(app: FastifyInstance, store: EventStore): void {
  app.get("/v1/search", async (request, reply) => {
    const query = SearchQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "invalid query", issues: query.error.issues });
    }
    const { match, ignoredTerms } = parseSearch(query.data.q);
    if (match === null) {
      return reply
        .code(400)
        .send({ error: `type at least ${String(MIN_SEARCH_CHARS)} characters of a word` });
    }

    const now = Date.now();
    const cursor = query.data.cursor === undefined ? null : parseCursor(query.data.cursor);
    if (cursor === null && query.data.cursor !== undefined) {
      return reply.code(400).send({ error: "invalid cursor" });
    }
    // Every page of a search sees the same moment in time, so new events don't
    // shuffle results between pages.
    const asOf = cursor?.asOf ?? now;
    const page = store.search({
      match,
      from: query.data.from ?? 0,
      to: Math.min(query.data.to ?? asOf, asOf),
      asOf,
      limit: query.data.limit,
      offset: cursor?.offset ?? 0,
      ...(query.data.app === undefined ? {} : { app: query.data.app }),
    });
    const body: SearchResponse = {
      results: page.hits.map(toResult),
      nextCursor: page.nextOffset === null ? null : `${String(asOf)}:${String(page.nextOffset)}`,
      ignoredTerms,
      capped: page.capped,
    };
    return body;
  });
}

function toResult(hit: SearchHit): SearchResult {
  return {
    focusEventId: hit.focusEventId,
    app: hit.app,
    title: toMatchedText(hit.markedTitle),
    snippet: hit.markedText === null ? null : toSnippet(toMatchedText(hit.markedText)),
    ts: hit.ts,
    matchCount: hit.matchCount,
    snapshotId: hit.snapshotId,
    session:
      hit.session === null ? null : { start: hit.session.startedAt, end: hit.session.endedAt },
  };
}

function parseCursor(raw: string): { asOf: number; offset: number } | null {
  const match = /^(\d{1,15}):(\d{1,9})$/.exec(raw);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { asOf: Number(match[1]), offset: Number(match[2]) };
}
