import { UI_BRIDGE_GLOBAL, UiBridge } from "@timefold/contracts";

/**
 * Reads the connection details placed on `window` by the preload script (in
 * Electron) or the dev plugin (in a browser). Validated, because it comes from
 * outside this bundle; a missing bridge is a setup error worth a clear message.
 */
export function readBridge(): UiBridge {
  const raw: unknown = Reflect.get(window, UI_BRIDGE_GLOBAL);
  const parsed = UiBridge.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `window.${UI_BRIDGE_GLOBAL} is missing or malformed. ` +
        "Open the UI through `pnpm dev` or the TimeFold app, not the Vite server alone.",
    );
  }
  return parsed.data;
}
