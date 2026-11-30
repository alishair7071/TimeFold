import { HistoryDeletion, type HistoryDeletionResponse } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { HistoryEraser } from "../maintenance/history-eraser.js";
import { excludedExes, type SettingsService } from "../settings-service.js";

/** `POST /v1/history/delete`. See HistoryDeletion. */
export function registerHistoryRoute(
  app: FastifyInstance,
  eraser: HistoryEraser,
  settings: SettingsService,
): void {
  app.post("/v1/history/delete", async (request, reply) => {
    const body = HistoryDeletion.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: "invalid body", issues: body.error.issues });
    }
    const deletion = body.data;
    if (deletion.kind === "app") {
      // Otherwise it would be recorded again right away, under its name.
      const excluded = settings.current === null ? [] : excludedExes(settings.current);
      if (!excluded.includes(deletion.exe.toLowerCase())) {
        return reply.code(409).send({ error: "exclude the app first" });
      }
    }
    await eraser.erase(deletion);
    const response: HistoryDeletionResponse = { deleted: true };
    return response;
  });
}
