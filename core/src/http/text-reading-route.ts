import { TextReading } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { TextReadingSwitch } from "../text-reading.js";

/** `GET` and `POST /v1/text-reading`: whether text is being read, and the switch. */
export function registerTextReadingRoute(app: FastifyInstance, reading: TextReadingSwitch): void {
  app.get("/v1/text-reading", (): TextReading => ({ paused: reading.paused }));

  app.post("/v1/text-reading", async (request, reply) => {
    const body = TextReading.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: "invalid body" });
    reading.set(body.data.paused);
    return { paused: reading.paused } satisfies TextReading;
  });
}
