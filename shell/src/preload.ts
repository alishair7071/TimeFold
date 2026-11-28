/**
 * Runs in the renderer before the UI, with access to a small Electron API, and
 * hands the UI exactly one thing: `window.timefold` = { apiBaseUrl, token }.
 *
 * contextIsolation keeps this script's world separate from the page's, so the
 * page can't reach ipcRenderer or Node; contextBridge copies the plain object
 * across. The UI validates the shape itself (ui/src/read-bridge.ts).
 *
 * sendSync is normally discouraged because it blocks the renderer, but this is
 * one tiny call before the page starts, and the UI needs the value synchronously
 * on its first line.
 */
import { contextBridge, ipcRenderer } from "electron";
import { UI_BRIDGE_GLOBAL } from "@timefold/contracts";
import { BRIDGE_CHANNEL } from "./bridge-channel";

contextBridge.exposeInMainWorld(UI_BRIDGE_GLOBAL, ipcRenderer.sendSync(BRIDGE_CHANNEL) as unknown);
