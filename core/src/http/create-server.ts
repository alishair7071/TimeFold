import type { StatusResponse } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from "fastify";
import type { Logger } from "pino";
import type { AppIcons } from "../app-icons.js";
import type { RollupService } from "../rollup-service.js";
import { registerAppIconRoute } from "./app-icon-route.js";
import type { ChangeStreams } from "./change-streams.js";
import { registerEventsRoute } from "./events-route.js";
import { installRequestGuard, type RequestGuardOptions } from "./request-guard.js";
import type { TextReadingSwitch } from "../text-reading.js";
import { registerRollupsRoute } from "./rollups-route.js";
import { registerSearchRoute } from "./search-route.js";
import { registerSessionsRoute } from "./sessions-route.js";
import { registerSnapshotRoutes } from "./snapshot-route.js";
import { registerStatusRoute } from "./status-route.js";
import { registerSummaryRoute } from "./summary-route.js";
import { registerTextReadingRoute } from "./text-reading-route.js";

export interface ServerOptions extends RequestGuardOptions {
  store: EventStore;
  rollups: RollupService;
  icons: AppIcons;
  textReading: TextReadingSwitch;
  streams: ChangeStreams;
  status: () => StatusResponse;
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
  registerTextReadingRoute(app, options.textReading);
  options.streams.register(app);
  return app;
}
