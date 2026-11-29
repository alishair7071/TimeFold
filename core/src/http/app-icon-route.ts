import { AppIconQuery } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { AppIcons } from "../app-icons.js";

/** `GET /v1/app-icon?app=`: the program's own icon as PNG, or 204 if it has none. */
export function registerAppIconRoute(app: FastifyInstance, icons: AppIcons): void {
  app.get("/v1/app-icon", async (request, reply) => {
    const query = AppIconQuery.safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send({ error: "invalid query", issues: query.error.issues });
    }
    const png = await icons.get(query.data.app);
    // 204 rather than 404: having no icon is normal, and browsers log every 404.
    if (png === null) return reply.code(204).send();
    return reply.type("image/png").header("X-Content-Type-Options", "nosniff").send(png);
  });
}
