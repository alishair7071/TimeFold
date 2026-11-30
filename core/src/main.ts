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
import { ChangeFeed } from "./change-feed.js";
import { AppIcons } from "./app-icons.js";
import { CaptureSupervisor } from "./capture/capture-supervisor.js";
import { resolveCapturePath } from "./capture/resolve-capture-path.js";
import { parseCoreConfig } from "./core-config.js";
import { createCoreLogger } from "./core-logger.js";
import { acquireDataDirLock } from "./data-dir-lock.js";
import { DEFAULT_MAX_DELAY_MS, EventBatcher, LIVE_MAX_DELAY_MS } from "./event-batcher.js";
import { writeHandshake } from "./handshake.js";
import { ChangeStreams } from "./http/change-streams.js";
import { createServer } from "./http/create-server.js";
import { RollupService } from "./rollup-service.js";
import { startRunHeartbeat } from "./run-heartbeat.js";
import { installShutdown } from "./shutdown.js";
import { TextReadingSwitch } from "./text-reading.js";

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

// Before anything is captured: close out a previous run that died without a
// clean stop, so its last session ends where it really ended.
const run = store.startRun(Date.now());
if (run.recovered.length > 0) {
  logger.warn({ recovered: run.recovered }, "previous run did not stop cleanly; closed it");
}

const rollups = new RollupService(store);
const feed = new ChangeFeed();
const streams = new ChangeStreams(feed, logger);
// First subscriber, so the cache is right before any UI hears of the change.
feed.subscribe(({ from }) => rollups.invalidateFrom(from));

const captureProgram = resolveCapturePath(config.captureBin);
const icons = new AppIcons({ store, program: captureProgram, dataDir: config.dataDir, logger });

const textReading = new TextReadingSwitch(config.dataDir, logger);

const batcher = new EventBatcher({
  store,
  logger,
  maxDelayMs: () => (streams.hasClients ? LIVE_MAX_DELAY_MS : DEFAULT_MAX_DELAY_MS),
  onStored: (change) => feed.publish(change),
});
const supervisor = new CaptureSupervisor({
  capture: {
    command: captureProgram.command,
    args: [...captureProgram.args, "--config-dir", config.dataDir],
  },
  logger,
  onEvent: (event) => {
    batcher.add(event);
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
  rollups,
  icons,
  streams,
  textReading,
  status: () => ({ ...supervisor.status(), textReadingPaused: textReading.paused }),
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
const stopHeartbeat = startRunHeartbeat(store, run.runId, logger);

// Order matters: stopping capture writes capture_stopped into the batcher, the
// flush writes it to disk, and only then is the run marked finished.
installShutdown(
  [
    { name: "stop capture", run: () => supervisor.stop() },
    { name: "stop heartbeat", run: stopHeartbeat },
    { name: "flush events", run: () => batcher.close() },
    // server.close() waits for open responses, and streams never end by themselves.
    { name: "end streams", run: () => streams.closeAll() },
    { name: "close server", run: () => server.close() },
    { name: "finish run", run: () => store.finishRun(run.runId, Date.now()) },
    { name: "close database", run: () => store.close() },
    { name: "release lock", run: () => lock.release() },
  ],
  logger,
);

writeHandshake(apiBaseUrl, token);
