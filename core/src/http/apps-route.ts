import type { AppsResponse } from "@timefold/contracts";
import type { FastifyInstance } from "fastify";
import type { RecentApps } from "../recent-apps.js";

/** `GET /v1/apps`: the apps used in the last 90 days. */
export function registerAppsRoute(app: FastifyInstance, apps: RecentApps): void {
  app.get("/v1/apps", () => {
    const response: AppsResponse = { apps: apps.list(Date.now()) };
    return response;
  });
}
