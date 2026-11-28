/**
 * Core entry point. Headless: runs from a terminal with no Electron and no UI.
 *
 *   tsx core/src/main.ts --data-dir C:\path\to\data
 *
 * prints one handshake line with the API URL and token; use them with curl.
 */
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { SqliteEventStore } from "@timefold/storage";
import { CaptureSupervisor } from "./capture/capture-supervisor.js";
import { resolveCapturePath } from "./capture/resolve-capture-path.js";
import { parseCoreConfig } from "./core-config.js";
import { createCoreLogger } from "./core-logger.js";
import { acquireDataDirLock } from "./data-dir-lock.js";
import { writeHandshake } from "./handshake.js";
import { createServer } from "./http/create-server.js";
import { installShutdown } from "./shutdown.js";

/**
 * Bind to the IPv4 loopback literal, never "localhost". "localhost" can resolve
 * to ::1 or 127.0.0.1 depending on the machine, and the API URL handed to
 * clients, the Host check, and the bind address must all be the same spelling.
 */
const BIND_HOST = "127.0.0.1";

const config = parseCoreConfig(process.argv.slice(2));
mkdirSync(config.dataDir, { recursive: true });
const logger = await createCoreLogger(config);

// The boundary for anything nobody else handled: log it with full detail, then
// exit non-zero. The launcher sees core die and reports it.
process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "uncaught exception");
  logger.flush();
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled rejection");
  logger.flush();
  process.exit(1);
});

const lock = acquireDataDirLock(config.dataDir);
const store = new SqliteEventStore(join(config.dataDir, "timefold.db"));
logger.info({ migrations: store.migrationReport }, "database ready");

const supervisor = new CaptureSupervisor({
  capture: resolveCapturePath({ captureBin: config.captureBin, dataDir: config.dataDir }),
  logger,
  onEvent: (event) => {
    store.insertEvent(event);
  },
});

// A fresh 256-bit token every launch. It lives only in memory here and in the
// handshake line read by the launcher; nothing writes it to disk.
const token = randomBytes(32).toString("base64url");
let apiHost = "";
const server = createServer({
  token,
  expectedHost: () => apiHost,
  allowedOrigins: config.allowedOrigins,
  store,
  status: () => supervisor.status(),
  logger,
});

// Port 0: the OS picks a free port, so two dev setups or a stale process can
// never collide on a hardcoded one.
await server.listen({ host: BIND_HOST, port: 0 });
const address = server.server.address();
if (address === null || typeof address === "string") {
  throw new Error(`unexpected server address: ${String(address)}`);
}
apiHost = `${BIND_HOST}:${String(address.port)}`;
const apiBaseUrl = `http://${apiHost}`;
logger.info({ apiBaseUrl }, "API listening");

supervisor.start();

installShutdown(
  [
    { name: "stop capture", run: () => supervisor.stop() },
    { name: "close server", run: () => server.close() },
    { name: "close database", run: () => store.close() },
    { name: "release lock", run: () => lock.release() },
  ],
  logger,
);

writeHandshake(apiBaseUrl, token);
