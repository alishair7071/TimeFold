import { BrowserWindow } from "electron";

export interface MainWindow {
  show(): void;
  toggle(): void;
  /** Lets the next close actually close instead of hiding (used on quit). */
  allowClose(): void;
}

export function createMainWindow(options: {
  url: string;
  preload: string;
  icon: string;
}): MainWindow {
  const window = new BrowserWindow({
    width: 1000,
    height: 720,
    show: false,
    title: "TimeFold",
    icon: options.icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: options.preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // The UI is a closed app: no popups, no navigating away from it.
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  // Closing hides to the tray; capture keeps running. Only quitting closes it.
  let closable = false;
  window.on("close", (event) => {
    if (closable) return;
    event.preventDefault();
    window.hide();
  });

  window.once("ready-to-show", () => window.show());
  void window.loadURL(options.url);

  const show = (): void => {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };
  return {
    show,
    toggle: () => (window.isVisible() ? window.hide() : show()),
    allowClose: () => {
      closable = true;
    },
  };
}
