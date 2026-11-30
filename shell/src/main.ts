/**
 * Electron main process. Deliberately thin: start core, show the UI, live in the tray.
 * Everything with real logic lives in core, which runs fine without any of this.
 */
import { join } from "node:path";
import { DEFAULT_HOTKEY, Hotkey, type UiBridgeData } from "@timefold/contracts";
import { app, dialog, ipcMain } from "electron";
import { createAppTray, type AppTray } from "./app-tray";
import {
  BRIDGE_CHANNEL,
  GET_LOGIN_ITEM_CHANNEL,
  HIDE_WINDOW_CHANNEL,
  SET_HOTKEY_CHANNEL,
  SET_LOGIN_ITEM_CHANNEL,
} from "./bridge-channel";
import { createCoreClient, type CoreClient } from "./core-client";
import { startCore, type RunningCore } from "./core-process";
import { GlobalHotkey } from "./global-hotkey";
import { HIDDEN_ARGUMENT, readLoginItem, writeLoginItem } from "./login-item";
import { createMainWindow, type MainWindow } from "./main-window";
import { watchRecordingStatus, type RecordingStatus } from "./recording-status";
import { loadShellConfig } from "./shell-config";
import { createShellLogger, type ShellLogger } from "./shell-logger";
import { registerUiScheme, serveUi } from "./ui-protocol";

// Two instances would run two cores capturing into one data directory. The
// second instance exits here and the first one is told to show its window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (!app.isPackaged) app.setPath("userData", join(app.getPath("appData"), "TimeFold-dev"));
  registerUiScheme();
  void app.whenReady().then(start);
}

let core: RunningCore | null = null;
let window: MainWindow | null = null;
// Module scope so the tray icon is never garbage-collected (it would vanish).
let tray: AppTray | null = null;
let hotkey: GlobalHotkey | null = null;
let recording: RecordingStatus | null = null;
let quitting = false;

async function start(): Promise<void> {
  const config = loadShellConfig();
  const log = createShellLogger(config.dataDir);
  log.info("shell starting", { version: app.getVersion(), packaged: app.isPackaged });

  try {
    core = await startCore(config, log);
  } catch (error) {
    fail(log, "TimeFold could not start its background service.", error);
    return;
  }
  core.onUnexpectedExit((reason) => fail(log, "TimeFold's background service stopped.", reason));

  const { apiBaseUrl, token } = core.handshake;
  const client = createCoreClient(core.handshake);

  // Before the window loads, so the page's first read already has the status.
  const shortcut = new GlobalHotkey(() => window?.toggleSearch(), log);
  hotkey = shortcut;
  shortcut.start(await savedHotkey(client, log));
  ipcMain.on(BRIDGE_CHANNEL, (event) => {
    const bridge: UiBridgeData = { apiBaseUrl, token, hotkey: shortcut.status };
    event.returnValue = bridge;
  });
  ipcMain.on(HIDE_WINDOW_CHANNEL, () => window?.hide());
  // The page is our own, but what arrives is checked all the same.
  ipcMain.handle(SET_HOTKEY_CHANNEL, (_event, value: unknown) =>
    shortcut.change(Hotkey.parse(value)),
  );
  ipcMain.handle(GET_LOGIN_ITEM_CHANNEL, () => readLoginItem());
  ipcMain.handle(SET_LOGIN_ITEM_CHANNEL, (_event, value: unknown) =>
    writeLoginItem(value === true),
  );
  if (config.ui.distDir !== undefined) serveUi(config.ui.distDir, apiBaseUrl);

  const icon = join(app.getAppPath(), "assets", "tray-icon.ico");
  window = createMainWindow({
    url: config.ui.url,
    preload: join(import.meta.dirname, "preload.cjs"),
    icon: join(app.getAppPath(), "assets", "app-icon.ico"),
    startHidden: process.argv.includes(HIDDEN_ARGUMENT),
  });

  const tell = (what: string, change: Promise<unknown>): void => {
    // Then the menu shows the state core really has, so nobody believes a pause
    // that didn't happen.
    change
      .catch((error: unknown) => {
        log.error(`could not ${what}`, { error: String(error) });
      })
      .finally(() => void recording?.refresh());
  };
  tray = createAppTray(icon, {
    open: () => window?.show(),
    toggle: () => window?.toggle(),
    pause: (durationMs) => tell("pause", client.pause(durationMs)),
    resume: () => tell("resume", client.resume()),
    setTextReading: (enabled) =>
      tell("switch text reading", client.changeSettings({ textReadingEnabled: enabled })),
    quit: () => app.quit(),
  });
  recording = watchRecordingStatus(client, (status) => tray?.update(status), log);

  app.on("second-instance", () => window?.show());
}

// Hidden windows don't count as closed, but if the last one ever does close,
// stay alive in the tray rather than quitting (Electron's default).
app.on("window-all-closed", () => undefined);

// Quit flows through here exactly once: stop core (which stops capture and
// closes the database) and only then let Electron exit.
app.on("before-quit", (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  window?.allowClose();
  recording?.stop();
  tray?.destroy();
  // Here, not in will-quit: app.exit() below skips that event.
  hotkey?.stop();
  void (core?.stop() ?? Promise.resolve()).finally(() => app.exit(0));
});

/** Settings that can't be read are the Settings page's problem, not the hotkey's. */
async function savedHotkey(client: CoreClient, log: ShellLogger): Promise<Hotkey> {
  try {
    return (await client.settings()).settings.hotkey;
  } catch (error) {
    log.warn("using the default hotkey", { error: String(error) });
    return DEFAULT_HOTKEY;
  }
}

function fail(log: ShellLogger, message: string, detail: unknown): void {
  log.error(message, { detail });
  dialog.showErrorBox(
    "TimeFold",
    `${message}\n\n${String(detail)}\n\nLogs: ${app.getPath("userData")}\\logs`,
  );
  app.exit(1);
}
