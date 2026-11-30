import { SettingsDocument } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { SettingsService } from "../settings-service.js";

/**
 * `GET` and `PUT /v1/settings`, and `POST /v1/settings/reset` for settings that
 * can't be read.
 */
export function registerSettingsRoutes(app: FastifyInstance, settings: SettingsService): void {
  app.get("/v1/settings", async (_request, reply) => {
    return settings.document ?? reply.code(503).send({ error: settings.error ?? "not loaded" });
  });

  app.put("/v1/settings", async (request, reply) => {
    const body = SettingsDocument.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid settings", issues: body.error.issues });
    }
    const saved = await settings.update(body.data.settings, body.data.revision);
    return saved ?? reply.code(409).send({ error: "the settings changed meanwhile" });
  });

  app.post("/v1/settings/reset", async (_request, reply) => {
    if (settings.error === null) return reply.code(409).send({ error: "nothing to reset" });
    const saved = await settings.reset();
    return saved ?? reply.code(409).send({ error: "the settings changed meanwhile" });
  });
}
