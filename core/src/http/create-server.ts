import type { StatusResponse, StorageUsage } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from "fastify";
import type { Logger } from "pino";
import type { AppIcons } from "../app-icons.js";
import type { HistoryEraser } from "../maintenance/history-eraser.js";
import type { PauseService } from "../pause-service.js";
import type { RecentApps } from "../recent-apps.js";
import type { RollupService } from "../rollup-service.js";
import type { SettingsService } from "../settings-service.js";
import { registerAppIconRoute } from "./app-icon-route.js";
import { registerAppsRoute } from "./apps-route.js";
import type { ChangeStreams } from "./change-streams.js";
import { registerEventsRoute } from "./events-route.js";
import { registerHistoryRoute } from "./history-route.js";
import { registerPauseRoutes } from "./pause-route.js";
import { installRequestGuard, type RequestGuardOptions } from "./request-guard.js";
import { registerRollupsRoute } from "./rollups-route.js";
import { registerSearchRoute } from "./search-route.js";
import { registerSessionsRoute } from "./sessions-route.js";
import { registerSettingsRoutes } from "./settings-route.js";
import { registerSnapshotRoutes } from "./snapshot-route.js";
import { registerStatusRoute } from "./status-route.js";
import { registerStorageRoute } from "./storage-route.js";
import { registerSummaryRoute } from "./summary-route.js";

export interface ServerOptions extends RequestGuardOptions {
  store: EventStore;
  rollups: RollupService;
  icons: AppIcons;
  settings: SettingsService;
  pauses: PauseService;
  eraser: HistoryEraser;
  recentApps: RecentApps;
  streams: ChangeStreams;
  status: () => StatusResponse;
  storageUsage: () => StorageUsage;
  logger: Logger;
}

export function createServer(options: ServerOptions): FastifyInstance {
  // Typed as Fastify's base logger interface so the instance has Fastify's
  // default generic signature, which the route modules accept.
  const httpLogger: FastifyBaseLogger = options.logger.child({ module: "http" });
  const app = Fastify({
    loggerInstance: httpLogger,
    // The UI polls every few seconds; per-request log lines would drown everything
    // else. Errors are still logged.
    logController: new LogController({ disableRequestLogging: true }),
  });
  installRequestGuard(app, options);
  registerEventsRoute(app, options.store);
  registerStatusRoute(app, options.status);
  registerSummaryRoute(app, options.store);
  registerSessionsRoute(app, options.store);
  registerRollupsRoute(app, options.rollups);
  registerAppIconRoute(app, options.icons);
  registerSearchRoute(app, options.store);
  registerSnapshotRoutes(app, options.store);
  registerSettingsRoutes(app, options.settings);
  registerPauseRoutes(app, options.pauses);
  registerHistoryRoute(app, options.eraser, options.settings);
  registerStorageRoute(app, options.storageUsage);
  registerAppsRoute(app, options.recentApps);
  options.streams.register(app);
  return app;
}
