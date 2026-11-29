import { SessionsQuery, type SessionsResponse } from "@timefold/contracts";
import type { EventStore, SessionCursor } from "@timefold/storage";
import type { FastifyInstance } from "fastify";
import { capRangeAtNow } from "./cap-range-at-now.js";
import { decodeCursor, encodeCursor } from "./event-cursor.js";

/** `GET /v1/sessions?from=&to=&limit=&cursor=`: newest first, keyset-paginated. */
export function registerSessionsRoute(app: FastifyInstance, store: EventStore): void {
  app.get("/v1/sessions", async (request, reply) => {
    const query = SessionsQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "invalid query", issues: query.error.issues });
    }

    let before: SessionCursor | undefined;
    if (query.data.cursor !== undefined) {
      const key = decodeCursor(query.data.cursor);
      if (key === null) return reply.code(400).send({ error: "invalid cursor" });
      before = { start: key.position, id: key.id };
    }

    const { limit } = query.data;
    const sessions = store.listSessions({
      ...capRangeAtNow(query.data, Date.now()),
      limit,
      ...(before === undefined ? {} : { before }),
    });
    const last = sessions.at(-1);
    const body: SessionsResponse = {
      sessions,
      nextCursor:
        last !== undefined && sessions.length === limit
          ? encodeCursor({ position: last.start, id: last.id })
          : null,
    };
    return body;
  });
}
