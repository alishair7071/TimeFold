import { z } from "zod";

/** Name of the global the UI reads its connection details from: `window.timefold`. */
export const UI_BRIDGE_GLOBAL = "timefold";

/**
 * What the UI needs to reach core. Placed on `window` by the Electron preload
 * script, or by a dev-only Vite plugin when the UI runs in a plain browser.
 * Both are copied from the core handshake, never hardcoded.
 */
export const UiBridge = z.strictObject({
  apiBaseUrl: z.url({ protocol: /^http$/ }),
  token: z.string().min(32),
});

export type UiBridge = z.infer<typeof UiBridge>;
