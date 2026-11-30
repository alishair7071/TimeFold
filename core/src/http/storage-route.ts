import type { StorageUsage } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";

/** `GET /v1/storage`: how much is stored, and since when. */
export function registerStorageRoute(app: FastifyInstance, usage: () => StorageUsage): void {
  app.get("/v1/storage", () => usage());
}
