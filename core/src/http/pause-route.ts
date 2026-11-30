import { PauseRequest, type PauseResponse } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { PauseService } from "../pause-service.js";

/** `POST /v1/pause` and `POST /v1/resume`. The state itself is part of `/v1/status`. */
export function registerPauseRoutes(app: FastifyInstance, pauses: PauseService): void {
  app.post("/v1/pause", async (request, reply) => {
    const body = PauseRequest.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", issues: body.error.issues });
    }
    const response: PauseResponse = { pause: await pauses.pause(body.data.durationMs) };
    return response;
  });

  app.post("/v1/resume", async () => {
    await pauses.resume();
    const response: PauseResponse = { pause: pauses.current };
    return response;
  });
}
