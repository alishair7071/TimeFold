/**
 * Locations shared by the dev scripts. Development only: packaged builds get
 * all of this from Electron (shell/src/shell-config.ts).
 */
import { dirname, join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dirname, "..");

/** Vite dev server. 127.0.0.1, matching how core binds, so nothing resolves "localhost" to ::1. */
export const UI_DEV_HOST = "127.0.0.1";
export const UI_DEV_PORT = 5173;
export const UI_DEV_URL = `http://${UI_DEV_HOST}:${String(UI_DEV_PORT)}`;

/** Same directory Electron uses in dev (userData redirected to TimeFold-dev). */
export function devDataDir(): string {
  const appData = process.env["APPDATA"];
  if (appData === undefined)
    throw new Error("APPDATA is not set; TimeFold development needs Windows.");
  return join(appData, "TimeFold-dev");
}

/** Seeded performance data (scripts/seed-perf-db.ts). Never a real data directory. */
export function perfDataDir(): string {
  return join(dirname(devDataDir()), "TimeFold-perf");
}

/** Run Vite's CLI with this Node, avoiding pnpm.cmd (Node won't spawn .cmd without a shell). */
export const VITE_CLI = join(REPO_ROOT, "ui", "node_modules", "vite", "bin", "vite.js");

/**
 * Vite's default config loader leaves workspace packages external, so Node
 * would load contracts' raw .ts source and fail on its `.js` import specifiers.
 * The "runner" loader transforms the config's imports through Vite itself.
 */
export const VITE_CONFIG_ARGS = ["--configLoader", "runner"];
