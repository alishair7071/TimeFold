import { z } from "zod";
import { Hotkey } from "./hotkey.js";

/** Name of the global the UI reads its connection details from: `window.timefold`. */
export const UI_BRIDGE_GLOBAL = "timefold";

/** Whether the shell owns its global shortcut. */
export const HotkeyStatus = z.strictObject({
  hotkey: Hotkey,
  /** False when another application already uses it. */
  registered: z.boolean(),
});
export type HotkeyStatus = z.infer<typeof HotkeyStatus>;

/** The shell's answer to a new hotkey. "in-use": the old one is still in place. */
export const HotkeyChange = z.strictObject({ result: z.enum(["registered", "in-use"]) });
export type HotkeyChange = z.infer<typeof HotkeyChange>;

/** Whether Windows starts TimeFold when you sign in, read from Windows each time. */
export const LoginItem = z.strictObject({
  /** False in development, where it would register Electron itself. */
  available: z.boolean(),
  enabled: z.boolean(),
});
export type LoginItem = z.infer<typeof LoginItem>;

/** A function only the preload script can provide; absent in a plain browser. */
function shellFunction<T>() {
  return z.custom<T>((value) => typeof value === "function", "expected a function").optional();
}

/** What the shell sends the preload script: plain data, safe to copy over IPC. */
export const UiBridgeData = z.strictObject({
  apiBaseUrl: z.url({ protocol: /^http$/ }),
  token: z.string().min(32),
  /** Absent when the UI runs in a plain browser, where there is no shell. */
  hotkey: HotkeyStatus.optional(),
});
export type UiBridgeData = z.infer<typeof UiBridgeData>;

/** Calls back whenever the shell wants Search shown, ready to type. */
export type OnOpenSearch = (listener: () => void) => () => void;

/**
 * What the UI finds on `window`. Placed there by the Electron preload script,
 * or by a dev-only Vite plugin when the UI runs in a plain browser. The
 * connection details are copied from the core handshake, never hardcoded.
 */
export const UiBridge = UiBridgeData.extend({
  /** Returns an unsubscribe function. */
  onOpenSearch: shellFunction<OnOpenSearch>(),
  hideWindow: shellFunction<() => void>(),
  /** Registers a new hotkey. Saving it is the UI's job, and only after "registered". */
  setHotkey: shellFunction<(hotkey: Hotkey) => Promise<HotkeyChange>>(),
  getLoginItem: shellFunction<() => Promise<LoginItem>>(),
  setLoginItem: shellFunction<(enabled: boolean) => Promise<LoginItem>>(),
});
export type UiBridge = z.infer<typeof UiBridge>;
