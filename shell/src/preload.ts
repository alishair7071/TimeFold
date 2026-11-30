/**
 * Runs in the renderer before the UI, with access to a small Electron API, and
 * hands the UI exactly one thing: `window.timefold`, the connection details plus
 * a way to hear "show Search" and to hide the window.
 *
 * contextIsolation keeps this script's world separate from the page's, so the
 * page can't reach ipcRenderer or Node; contextBridge copies the plain data
 * across and wraps the function. The UI validates the shape itself
 * (ui/src/read-bridge.ts).
 *
 * sendSync is normally discouraged because it blocks the renderer, but this is
 * one tiny call before the page starts, and the UI needs the value synchronously
 * on its first line.
 */
import { UI_BRIDGE_GLOBAL, type OnOpenSearch, type UiBridgeData } from "@timefold/contracts";
import { contextBridge, ipcRenderer } from "electron";
import { BRIDGE_CHANNEL, HIDE_WINDOW_CHANNEL, OPEN_SEARCH_CHANNEL } from "./bridge-channel";

const data = ipcRenderer.sendSync(BRIDGE_CHANNEL) as UiBridgeData;

// The page's listener is called with nothing: the IPC event object would give
// it a reference to ipcRenderer.
const onOpenSearch: OnOpenSearch = (listener) => {
  const forward = (): void => listener();
  ipcRenderer.on(OPEN_SEARCH_CHANNEL, forward);
  return () => {
    ipcRenderer.removeListener(OPEN_SEARCH_CHANNEL, forward);
  };
};

const hideWindow = (): void => ipcRenderer.send(HIDE_WINDOW_CHANNEL);

contextBridge.exposeInMainWorld(UI_BRIDGE_GLOBAL, { ...data, onOpenSearch, hideWindow });
