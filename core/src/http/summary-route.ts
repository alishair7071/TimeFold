import { SummaryQuery, type SummaryResponse } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import type { FastifyInstance } from "fastify";
import { capRangeAtNow } from "./cap-range-at-now.js";

/**
 * `GET /v1/summary?from=&to=`: active time, app count, switch count and
 * per-app totals for the range. Ranges over 31 days are rejected for now.
 */
export function registerSummaryRoute(app: FastifyInstance, store: EventStore): void {
  app.get("/v1/summary", async (request, reply) => {
    const query = SummaryQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "invalid query", issues: query.error.issues });
    }
    const body: SummaryResponse = store.summarize(capRangeAtNow(query.data, Date.now()));
    return body;
  });
}
