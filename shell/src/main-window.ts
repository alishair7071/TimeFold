import { BrowserWindow } from "electron";
import { OPEN_SEARCH_CHANNEL } from "./bridge-channel";

export interface MainWindow {
  show(): void;
  toggle(): void;
  hide(): void;
  /** The global shortcut: shows Search, or hides the window if it has focus. */
  toggleSearch(): void;
  /** Lets the next close actually close instead of hiding (used on quit). */
  allowClose(): void;
}

export function createMainWindow(options: {
  url: string;
  preload: string;
  icon: string;
  /** Started by Windows: stay in the tray. */
  startHidden: boolean;
}): MainWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1080,
    minHeight: 640,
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

  if (!options.startHidden) window.once("ready-to-show", () => window.show());
  void window.loadURL(options.url);

  const show = (): void => {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };
  return {
    show,
    toggle: () => (window.isVisible() ? window.hide() : show()),
    hide: () => window.hide(),
    toggleSearch: () => {
      // Focused, not visible: a window behind others should come to the front.
      if (window.isFocused()) {
        window.hide();
        return;
      }
      // While the page is still loading, nobody listens yet, so it opens on Home.
      window.webContents.send(OPEN_SEARCH_CHANNEL);
      show();
    },
    allowClose: () => {
      closable = true;
    },
  };
}
