/**
 * Runs in the renderer before the UI, with access to a small Electron API, and
 * hands the UI exactly one thing: `window.timefold`, the connection details plus
 * the few things only the shell can do (see UiBridge).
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
import {
  UI_BRIDGE_GLOBAL,
  type HotkeyChange,
  type LoginItem,
  type OnOpenSearch,
  type UiBridgeData,
} from "@timefold/contracts";
import { contextBridge, ipcRenderer } from "electron";
import {
  BRIDGE_CHANNEL,
  GET_LOGIN_ITEM_CHANNEL,
  HIDE_WINDOW_CHANNEL,
  OPEN_SEARCH_CHANNEL,
  SET_HOTKEY_CHANNEL,
  SET_LOGIN_ITEM_CHANNEL,
} from "./bridge-channel";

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

// Main checks every value that arrives; nothing here is trusted.
const setHotkey = (hotkey: string) =>
  ipcRenderer.invoke(SET_HOTKEY_CHANNEL, hotkey) as Promise<HotkeyChange>;
const getLoginItem = () => ipcRenderer.invoke(GET_LOGIN_ITEM_CHANNEL) as Promise<LoginItem>;
const setLoginItem = (enabled: boolean) =>
  ipcRenderer.invoke(SET_LOGIN_ITEM_CHANNEL, enabled) as Promise<LoginItem>;

contextBridge.exposeInMainWorld(UI_BRIDGE_GLOBAL, {
  ...data,
  onOpenSearch,
  hideWindow,
  setHotkey,
  getLoginItem,
  setLoginItem,
});
