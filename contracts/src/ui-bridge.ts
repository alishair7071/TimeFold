import { z } from "zod";

/** Name of the global the UI reads its connection details from: `window.timefold`. */
export const UI_BRIDGE_GLOBAL = "timefold";

/** Whether the shell owns its global shortcut. */
export const HotkeyStatus = z.strictObject({
  /** For display, e.g. "Ctrl Alt T". */
  label: z.string().min(1),
  /** False when another application already uses it. */
  registered: z.boolean(),
});
export type HotkeyStatus = z.infer<typeof HotkeyStatus>;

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
  /** Only the preload script can provide this; returns an unsubscribe function. */
  onOpenSearch: z
    .custom<OnOpenSearch>((value) => typeof value === "function", "expected a function")
    .optional(),
  hideWindow: z
    .custom<() => void>((value) => typeof value === "function", "expected a function")
    .optional(),
});
export type UiBridge = z.infer<typeof UiBridge>;
