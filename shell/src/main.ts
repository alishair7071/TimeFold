/**
 * Electron main process. Deliberately thin: start core, show the UI, live in the tray.
 * Everything with real logic lives in core, which runs fine without any of this.
 */
import { join } from "node:path";
import type { UiBridgeData } from "@timefold/contracts";
import { app, dialog, ipcMain, type Tray } from "electron";
import { createAppTray } from "./app-tray";
import { BRIDGE_CHANNEL, HIDE_WINDOW_CHANNEL } from "./bridge-channel";
import { startCore, type RunningCore } from "./core-process";
import { registerGlobalHotkey, unregisterGlobalHotkeys } from "./global-hotkey";
import { createMainWindow, type MainWindow } from "./main-window";
import { loadShellConfig } from "./shell-config";
import { createTextReadingControl, type TextReadingControl } from "./text-reading-control";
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
let tray: Tray | null = null;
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

  // Before the window loads, so the page's first read already has the status.
  const hotkey = registerGlobalHotkey(() => window?.toggleSearch(), log);
  const bridge: UiBridgeData = {
    apiBaseUrl: core.handshake.apiBaseUrl,
    token: core.handshake.token,
    hotkey,
  };
  ipcMain.on(BRIDGE_CHANNEL, (event) => {
    event.returnValue = bridge;
  });
  ipcMain.on(HIDE_WINDOW_CHANNEL, () => window?.hide());
  if (config.ui.distDir !== undefined) serveUi(config.ui.distDir, bridge.apiBaseUrl);

  const icon = join(app.getAppPath(), "assets", "tray-icon.ico");
  window = createMainWindow({
    url: config.ui.url,
    preload: join(import.meta.dirname, "preload.cjs"),
    icon: join(app.getAppPath(), "assets", "app-icon.ico"),
  });
  let textReading: TextReadingControl;
  try {
    textReading = await createTextReadingControl(core.handshake, log);
  } catch (error) {
    fail(log, "TimeFold's background service did not answer.", error);
    return;
  }
  tray = createAppTray({
    icon,
    textReading,
    onToggle: () => window?.toggle(),
    onQuit: () => app.quit(),
  });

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
  tray?.destroy();
  // Here, not in will-quit: app.exit() below skips that event.
  unregisterGlobalHotkeys();
  void (core?.stop() ?? Promise.resolve()).finally(() => app.exit(0));
});

function fail(log: ShellLogger, message: string, detail: unknown): void {
  log.error(message, { detail });
  dialog.showErrorBox(
    "TimeFold",
    `${message}\n\n${String(detail)}\n\nLogs: ${app.getPath("userData")}\\logs`,
  );
  app.exit(1);
}
