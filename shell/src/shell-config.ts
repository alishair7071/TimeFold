import { join, resolve } from "node:path";
import { app } from "electron";

/** Fixed origin the packaged UI is served from (see ui-protocol.ts). */
export const PACKAGED_UI_ORIGIN = "app://timefold";

export interface ShellConfig {
  dataDir: string;
  /** How to launch core: Electron-as-Node when packaged, system Node + tsx in dev. */
  core: { command: string; args: string[]; env: NodeJS.ProcessEnv };
  /** Packaged capture exe, or undefined in dev (core then uses the repo venv). */
  captureBin: string | undefined;
  /** What the window loads, and the origin core must allow for it. */
  ui: { url: string; origin: string; distDir: string | undefined };
}

/**
 * The shell's only reads of process.env and the only place that knows how
 * packaged and development layouts differ.
 *
 * Packaged (resources/ next to TimeFold.exe):
 *   resources/core/dist/main.js         core, bundled
 *   resources/capture/timefold-capture.exe
 *   resources/ui/                       built UI
 *
 * Development: everything runs from the repo. scripts/dev-shell.ts starts Vite
 * and passes its URL in TIMEFOLD_DEV_UI_URL.
 */
export function loadShellConfig(): ShellConfig {
  // userData is %APPDATA%\TimeFold when packaged. In dev it's redirected (in
  // main.ts, before ready) to %APPDATA%\TimeFold-dev, so experiments never touch
  // an installed copy's history.
  const dataDir = app.getPath("userData");

  if (app.isPackaged) {
    const resources = process.resourcesPath;
    return {
      dataDir,
      core: {
        // Electron's own binary runs core as plain Node when this variable is
        // set. That avoids shipping a second Node runtime in the installer.
        command: process.execPath,
        args: [join(resources, "core", "dist", "main.js")],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      },
      captureBin: join(resources, "capture", "timefold-capture.exe"),
      ui: {
        url: `${PACKAGED_UI_ORIGIN}/index.html`,
        origin: PACKAGED_UI_ORIGIN,
        distDir: join(resources, "ui"),
      },
    };
  }

  const devUiUrl = process.env["TIMEFOLD_DEV_UI_URL"];
  if (devUiUrl === undefined) {
    throw new Error("TIMEFOLD_DEV_UI_URL is not set. Start development with `pnpm dev:shell`.");
  }
  const repoRoot = resolve(app.getAppPath(), "..");
  return {
    dataDir,
    core: {
      command: "node",
      args: ["--import", "tsx", join(repoRoot, "core", "src", "main.ts")],
      env: process.env,
    },
    captureBin: undefined,
    ui: { url: devUiUrl, origin: new URL(devUiUrl).origin, distDir: undefined },
  };
}
