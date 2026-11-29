/**
 * Runs in the renderer before the UI, with access to a small Electron API, and
 * hands the UI exactly one thing: `window.timefold`, the connection details
 * plus a way to hear "show the Timeline".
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
import { UI_BRIDGE_GLOBAL, type OnOpenTimeline, type UiBridgeData } from "@timefold/contracts";
import { contextBridge, ipcRenderer } from "electron";
import { BRIDGE_CHANNEL, OPEN_TIMELINE_CHANNEL } from "./bridge-channel";

const data = ipcRenderer.sendSync(BRIDGE_CHANNEL) as UiBridgeData;

// The page's listener is called with nothing: the IPC event object would give
// it a reference to ipcRenderer.
const onOpenTimeline: OnOpenTimeline = (listener) => {
  const forward = (): void => listener();
  ipcRenderer.on(OPEN_TIMELINE_CHANNEL, forward);
  return () => {
    ipcRenderer.removeListener(OPEN_TIMELINE_CHANNEL, forward);
  };
};

contextBridge.exposeInMainWorld(UI_BRIDGE_GLOBAL, { ...data, onOpenTimeline });
