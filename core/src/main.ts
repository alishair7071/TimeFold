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
import { DEFAULT_SETTINGS } from "@timefold/contracts";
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
import { HistoryEraser } from "./maintenance/history-eraser.js";
import { MaintenanceRunner } from "./maintenance/maintenance-runner.js";
import { Pruner } from "./maintenance/pruner.js";
import { WriteTurn } from "./maintenance/write-turn.js";
import { PauseService } from "./pause-service.js";
import { RecentApps } from "./recent-apps.js";
import { RollupService } from "./rollup-service.js";
import { startRunHeartbeat } from "./run-heartbeat.js";
import { captureConfig, excludedExes, SettingsService } from "./settings-service.js";
import { installShutdown } from "./shutdown.js";
import { StoreWriter } from "./store-writer.js";
import { EventGate } from "./event-gate.js";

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
const dbPath = join(config.dataDir, "timefold.db");
const store = new SqliteEventStore(dbPath);
logger.info({ migrations: store.migrationReport }, "database ready");
const turn = new WriteTurn();
const writer = new StoreWriter(turn, logger);

const settings = new SettingsService(store, writer, logger);
await settings.load(config.dataDir);
const gate = new EventGate();
const applyToGate = (): void => {
  const { current } = settings;
  if (current !== null) gate.configure(excludedExes(current), current.textReadingEnabled);
};
applyToGate();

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
const recentApps = new RecentApps(store);

const batcher = new EventBatcher({
  store,
  writer,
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
  onCaptureEvent: (event) => {
    const admitted = gate.admit(event);
    if (admitted !== null) batcher.add(admitted);
  },
  onOwnEvent: (event) => {
    batcher.add(event);
  },
  initialControls: () => {
    const { current } = settings;
    if (current === null) return [];
    const ts = Date.now();
    // The pause first: capture begins when it has its config.
    return [
      ...(pauses.current === null ? [] : [{ v: 1, type: "pause", ts } as const]),
      captureConfig(current, ts),
    ];
  },
});
const pauses = new PauseService({
  store,
  writer,
  gate,
  logger,
  addEvent: (event) => {
    batcher.add(event);
  },
  send: (control) => {
    supervisor.send(control);
  },
});

const onDeleted = (): void => {
  rollups.clear();
  recentApps.clear();
  feed.publish({ from: 0, to: Date.now() });
};
const maintenance = new MaintenanceRunner({ dbPath, turn, logger });
const pruner = new Pruner({
  runner: maintenance,
  settings: () => settings.current,
  onDeleted,
  logger,
});
const eraser = new HistoryEraser({
  runner: maintenance,
  gate,
  batcher,
  icons,
  pause: () => pauses.current,
  refocus: (ts) => {
    supervisor.send({ v: 1, type: "refocus", ts });
  },
  onDeleted: () => {
    onDeleted();
    pruner.measureSoon();
  },
});

settings.onChange((current, previous) => {
  // The gate first, so nothing slips through while capture hears of it.
  applyToGate();
  supervisor.send(captureConfig(current, Date.now()));
  if (!supervisor.started) supervisor.start();
  if (
    previous === null ||
    current.textRetentionDays !== previous.textRetentionDays ||
    current.activityRetentionDays !== previous.activityRetentionDays ||
    current.storageLimitGb !== previous.storageLimitGb
  ) {
    pruner.pruneSoon();
  }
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
  settings,
  pauses,
  eraser,
  recentApps,
  status: () => ({
    ...supervisor.status(),
    textReadingEnabled: settings.current?.textReadingEnabled ?? false,
    pause: pauses.current,
    settingsError: settings.error,
  }),
  storageUsage: () => ({
    databaseBytes: store.databaseBytes(),
    // Shown next to the limit's default when the settings can't be read.
    limitBytes: Math.round((settings.current ?? DEFAULT_SETTINGS).storageLimitGb * 1_000_000_000),
    breakdown: pruner.breakdown,
    oldestAt: store.oldestActivityAt(),
    cleaning: maintenance.cleaning,
  }),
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

await pauses.start();
// Without settings there is no telling what not to record (see SettingsService).
if (settings.current !== null) supervisor.start();
pruner.start();
const stopHeartbeat = startRunHeartbeat(store, writer, run.runId, logger);

// Order matters: stopping capture writes capture_stopped into the batcher, the
// flush writes it to disk, and only then is the run marked finished. Maintenance
// ends before that, so nothing competes with the last writes.
installShutdown(
  [
    { name: "stop capture", run: () => supervisor.stop() },
    { name: "stop heartbeat", run: stopHeartbeat },
    {
      name: "stop timers",
      run: () => {
        pauses.stop();
        pruner.stop();
      },
    },
    { name: "stop maintenance", run: () => maintenance.close() },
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
