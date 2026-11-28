/**
 * `pnpm dev:shell`: the real Electron shell against the Vite dev server.
 *
 * Electron spawns its own core (from source), exactly as the packaged app does,
 * so this exercises the full shell → core → capture chain. Don't run it at the
 * same time as `pnpm dev`: both use the TimeFold-dev data directory, and the
 * second core refuses to start, naming the first.
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  REPO_ROOT,
  UI_DEV_HOST,
  UI_DEV_PORT,
  UI_DEV_URL,
  VITE_CLI,
  VITE_CONFIG_ARGS,
} from "./dev-paths.js";

const shellDir = join(REPO_ROOT, "shell");

const bundled = spawnSync(process.execPath, ["--import", "tsx", "scripts/bundle.ts"], {
  cwd: shellDir,
  stdio: "inherit",
});
if (bundled.status !== 0) process.exit(bundled.status ?? 1);

const vite = spawn(
  process.execPath,
  [
    VITE_CLI,
    ...VITE_CONFIG_ARGS,
    "--host",
    UI_DEV_HOST,
    "--port",
    String(UI_DEV_PORT),
    "--strictPort",
  ],
  { cwd: join(REPO_ROOT, "ui"), stdio: "inherit" },
);

await waitForHttp(UI_DEV_URL);

// The electron package's main export is the path to its binary.
const electronPath = createRequire(join(shellDir, "package.json"))("electron") as string;
const electron = spawn(electronPath, ["."], {
  cwd: shellDir,
  stdio: "inherit",
  env: { ...process.env, TIMEFOLD_DEV_UI_URL: UI_DEV_URL },
});
electron.on("exit", (code) => {
  vite.kill();
  process.exit(code ?? 0);
});
process.on("SIGINT", () => electron.kill());

async function waitForHttp(url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      await fetch(url);
      return;
    } catch (error) {
      // Connection refused until Vite is listening; anything else is real.
      if (!(error instanceof TypeError)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`Vite did not start at ${url}`);
}
