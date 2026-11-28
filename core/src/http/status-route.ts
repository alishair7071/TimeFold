import type { StatusResponse } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";

/** `GET /v1/status`: is capture alive, and when did it last produce anything. */
export function registerStatusRoute(app: FastifyInstance, status: () => StatusResponse): void {
  app.get("/v1/status", () => status());
}
