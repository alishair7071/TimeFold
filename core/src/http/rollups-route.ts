import { RollupsRequest, type RollupsResponse } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { RollupService } from "../rollup-service.js";

/** `POST /v1/rollups`: active time per interval between the given boundaries. */
export function registerRollupsRoute(app: FastifyInstance, rollups: RollupService): void {
  app.post("/v1/rollups", async (request, reply) => {
    const body = RollupsRequest.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", issues: body.error.issues });
    }
    const response: RollupsResponse = rollups.rollup(body.data.boundaries, Date.now());
    return response;
  });
}
