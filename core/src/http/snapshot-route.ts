import {
  SnapshotQuery,
  type SessionSnapshotResponse,
  type SnapshotResponse,
} from "@timefold/contracts";
import { markOccurrences, type EventStore, type TextSnapshot } from "@timefold/storage";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { toMatchedText } from "../matched-text.js";
import { parseSearch } from "../search-query-parser.js";

const IdParams = z.strictObject({ id: z.coerce.number().int().positive() });

/** How far back an unchanged page's text may come from. */
const EARLIER_VISIT_MS = 24 * 60 * 60 * 1000;
/** Capture reads a page only after this long, so a shorter session has no text. */
const READ_AFTER_MS = 5_000;

/**
 * `GET /v1/snapshots/:id?q=`: a captured text, with the words of `q` marked.
 * `GET /v1/sessions/:id/snapshot`: the newest text read during a session.
 */
export function registerSnapshotRoutes(app: FastifyInstance, store: EventStore): void {
  app.get("/v1/snapshots/:id", async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    const query = SnapshotQuery.safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "invalid query" });

    const snapshot = store.snapshot(params.data.id);
    if (snapshot === null) return reply.code(404).send({ error: "no such snapshot" });
    // A one- or two-character search isn't in the index, so its matches are
    // marked here, the same way the scan marks them.
    const { match, scan } = parseSearch(query.data.q ?? "");
    const marked =
      match !== null
        ? store.markedSnapshot(snapshot.id, match)
        : scan === ""
          ? null
          : markOccurrences(snapshot.text, scan);
    return toResponse(snapshot, marked);
  });

  app.get("/v1/sessions/:id/snapshot", async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid session id" });

    const now = Date.now();
    const own = store.sessionSnapshot(params.data.id);
    const body: SessionSnapshotResponse =
      own === null
        ? { snapshot: earlierText(store, params.data.id, now), fromEarlierVisit: true }
        : { snapshot: toResponse(own, null), fromEarlierVisit: false };
    return body.snapshot === null ? { ...body, fromEarlierVisit: false } : body;
  });
}

/** Text that hadn't changed wasn't stored again; find where it was. */
function earlierText(
  store: EventStore,
  focusEventId: number,
  now: number,
): SnapshotResponse | null {
  const session = store.sessionOf(focusEventId, now);
  if (session === null) return null;
  if ((session.endedAt ?? now) - session.startedAt < READ_AFTER_MS) return null;
  const earlier = store.earlierSnapshot(session, {
    from: session.startedAt - EARLIER_VISIT_MS,
    to: session.startedAt,
  });
  return earlier === null ? null : toResponse(earlier, null);
}

function toResponse(snapshot: TextSnapshot, marked: string | null): SnapshotResponse {
  const { id, focusEventId, ts, app, title, truncated } = snapshot;
  const content = toMatchedText(marked ?? snapshot.text);
  return { id, focusEventId, ts, app, title, truncated, content };
}
