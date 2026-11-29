import type { StatusResponse } from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from "fastify";
import type { Logger } from "pino";
import { registerEventsRoute } from "./events-route.js";
import { installRequestGuard, type RequestGuardOptions } from "./request-guard.js";
import { registerSessionsRoute } from "./sessions-route.js";
import { registerStatusRoute } from "./status-route.js";
import { registerSummaryRoute } from "./summary-route.js";

export interface ServerOptions extends RequestGuardOptions {
  store: EventStore;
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
  return app;
}
