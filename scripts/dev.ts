/**
 * `pnpm dev`: core + Vite, for working on the UI in a normal browser.
 *
 *   1. Start core from source, allowing the Vite origin.
 *   2. Read core's handshake line (API URL + token).
 *   3. Start Vite with those values in its environment; the dev-bridge plugin
 *      injects them as window.timefold, just as Electron's preload would.
 *
 * Ctrl+C stops both. Core shuts down cleanly because its stdin closes.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { CoreHandshake } from "@timefold/contracts";
import {
  REPO_ROOT,
  UI_DEV_HOST,
  UI_DEV_PORT,
  UI_DEV_URL,
  VITE_CLI,
  VITE_CONFIG_ARGS,
  devDataDir,
  perfDataDir,
} from "./dev-paths.js";

// `pnpm dev:perf`: the seeded database instead of the dev one. Run it instead of
// `pnpm dev`, not next to it: Vite allows one dev server per project.
const perf = process.argv.includes("--perf");
const dataDir = perf ? perfDataDir() : devDataDir();
if (perf && !existsSync(join(dataDir, "timefold.db"))) {
  throw new Error(`${dataDir} has no database. Run \`pnpm seed:perf\` first.`);
}
const core = spawn(
  process.execPath,
  [
    "--import",
    "tsx",
    join(REPO_ROOT, "core", "src", "main.ts"),
    "--data-dir",
    dataDir,
    "--allowed-origin",
    UI_DEV_URL,
    // Same server, other spelling: harmless to allow, and saves confusion if
    // you type localhost in the address bar.
    "--allowed-origin",
    `http://localhost:${String(UI_DEV_PORT)}`,
    "--log-level",
    "debug",
  ],
  { cwd: REPO_ROOT, stdio: ["pipe", "pipe", "inherit"] },
);
core.on("exit", (code) => {
  process.stderr.write(`[dev] core exited (code ${String(code)})\n`);
  process.exit(code ?? 1);
});

const firstLine = await new Promise<string>((resolve) => {
  createInterface({ input: core.stdout }).once("line", resolve);
});
const handshake = CoreHandshake.parse(JSON.parse(firstLine));

process.stdout.write(
  `\n[dev] core ready  data: ${dataDir}\n` +
    `[dev] curl -H "Authorization: Bearer ${handshake.token}" ${handshake.apiBaseUrl}/v1/events\n` +
    `[dev] open ${UI_DEV_URL}\n\n`,
);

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
  {
    cwd: join(REPO_ROOT, "ui"),
    stdio: "inherit",
    env: {
      ...process.env,
      TIMEFOLD_DEV_API_BASE_URL: handshake.apiBaseUrl,
      TIMEFOLD_DEV_TOKEN: handshake.token,
    },
  },
);

const stop = (): void => {
  vite.kill();
  core.stdin.end();
};
process.on("SIGINT", stop);
vite.on("exit", stop);
