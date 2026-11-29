import { SessionsQuery, type SessionsResponse } from "@timefold/contracts";
import type { EventStore, SessionPosition } from "@timefold/storage";
import type { FastifyInstance } from "fastify";
import { capRangeAtNow } from "./cap-range-at-now.js";

/** `GET /v1/sessions?from=&to=&limit=&app=&before=&after=`. See SessionsQuery. */
export function registerSessionsRoute(app: FastifyInstance, store: EventStore): void {
  app.get("/v1/sessions", async (request, reply) => {
    const query = SessionsQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "invalid query", issues: query.error.issues });
    }

    const { limit, app: appName, before, after } = query.data;
    const sessions = store.listSessions({
      ...capRangeAtNow(query.data, Date.now()),
      limit,
      ...(appName === undefined ? {} : { app: appName === "" ? null : appName }),
      ...(before === undefined ? {} : { before: parseCursor(before) }),
      ...(after === undefined ? {} : { after: parseCursor(after) }),
    });
    const last = sessions.at(-1);
    const body: SessionsResponse = {
      sessions,
      nextCursor:
        last !== undefined && sessions.length === limit
          ? `${String(last.startedAt)}:${String(last.id)}`
          : null,
    };
    return body;
  });
}

/** The format was already checked by the SessionCursor contract. */
function parseCursor(raw: string): SessionPosition {
  const [startedAt, id] = raw.split(":");
  return { startedAt: Number(startedAt), id: Number(id) };
}
