import { EventsQuery, type EventsResponse } from "@timefold/contracts";
import type { EventCursor, EventStore } from "@timefold/storage";
import type { FastifyInstance } from "fastify";
import { decodeCursor, encodeCursor } from "./event-cursor.js";

/** `GET /v1/events?limit=&cursor=`: newest first, keyset-paginated. */
export function registerEventsRoute(app: FastifyInstance, store: EventStore): void {
  app.get("/v1/events", async (request, reply) => {
    const query = EventsQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "invalid query", issues: query.error.issues });
    }

    let before: EventCursor | undefined;
    if (query.data.cursor !== undefined) {
      const key = decodeCursor(query.data.cursor);
      if (key === null) return reply.code(400).send({ error: "invalid cursor" });
      before = { ts: key.position, id: key.id };
    }

    const events = store.listEvents({
      limit: query.data.limit,
      ...(before === undefined ? {} : { before }),
    });
    const last = events.at(-1);
    const body: EventsResponse = {
      events,
      nextCursor:
        last !== undefined && events.length === query.data.limit
          ? encodeCursor({ position: last.ts, id: last.id })
          : null,
    };
    return body;
  });
}
