import { UI_BRIDGE_GLOBAL, UiBridge } from "@timefold/contracts";
import type { Plugin } from "vite";

/**
 * Dev-server-only stand-in for Electron's preload script.
 *
 * In Electron, preload puts `window.timefold` in place before the UI runs. In a
 * plain browser there is no preload, so scripts/dev.ts reads core's handshake
 * and passes it here through two environment variables. This plugin writes the
 * same object into index.html as an inline script. UI code can't tell which one
 * it got, which is the point.
 *
 * Inactive when the variables are absent (`pnpm dev:shell`, where preload does
 * the job) and never part of a production build (`apply: "serve"`).
 */
export function injectDevBridge(): Plugin {
  return {
    name: "timefold-inject-dev-bridge",
    apply: "serve",
    transformIndexHtml() {
      const apiBaseUrl = process.env["TIMEFOLD_DEV_API_BASE_URL"];
      const token = process.env["TIMEFOLD_DEV_TOKEN"];
      if (apiBaseUrl === undefined || token === undefined) return [];

      const bridge = UiBridge.parse({ apiBaseUrl, token });
      // Escape "<" so no value can ever close the <script> element early.
      const json = JSON.stringify(bridge).replaceAll("<", "\\u003c");
      return [
        {
          tag: "script",
          children: `window[${JSON.stringify(UI_BRIDGE_GLOBAL)}] = Object.freeze(${json});`,
          injectTo: "head-prepend",
        },
      ];
    },
  };
}
