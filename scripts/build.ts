/**
 * `pnpm build`: everything that goes into the installer, then the installer.
 *
 *   1. contracts  committed generated files must be current
 *   2. ui         vite build                     → ui/dist
 *   3. core       esbuild bundle + sqlite binary  → core/bundle
 *   4. capture    PyInstaller one-folder exe      → capture/dist/timefold-capture
 *   5. shell      esbuild bundle                  → shell/dist
 *   6. installer  electron-builder NSIS           → shell/release
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { build } from "esbuild";
import { REPO_ROOT, VITE_CLI, VITE_CONFIG_ARGS } from "./dev-paths.js";

function step(name: string): void {
  process.stdout.write(`\n=== ${name} ===\n`);
}

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(" ")} exited with ${String(result.status)}`);
}

const node = process.execPath;

step("contracts: check generated files");
run(node, ["--import", "tsx", "scripts/check-generated.ts"], join(REPO_ROOT, "contracts"));

step("ui: vite build");
run(node, [VITE_CLI, "build", ...VITE_CONFIG_ARGS], join(REPO_ROOT, "ui"));

step("core: bundle");
const coreDir = join(REPO_ROOT, "core");
const bundleDir = join(coreDir, "bundle");
rmSync(bundleDir, { recursive: true, force: true });
await build({
  // The maintenance worker is a file of its own: a thread starts from a file.
  entryPoints: {
    main: join(coreDir, "src", "main.ts"),
    "maintenance-worker": join(coreDir, "src", "maintenance", "maintenance-worker.ts"),
  },
  outdir: join(bundleDir, "dist"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: true,
  // The native SQLite addon can't be bundled; it's copied in below.
  external: ["better-sqlite3"],
  // Some bundled CommonJS dependencies call require(); ESM has no require, so
  // provide one. Standard workaround for ESM bundles of CJS code.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: "warning",
});
// storage resolves its migrations as ../migrations relative to the running
// module. The bundle runs from bundle/dist/main.js, so they go in bundle/migrations.
cpSync(join(REPO_ROOT, "storage", "migrations"), join(bundleDir, "migrations"), {
  recursive: true,
});
writeFileSync(
  join(bundleDir, "package.json"),
  `${JSON.stringify({ type: "module", private: true })}\n`,
);
// better-sqlite3 13 ships a Node-API prebuild. Node-API is ABI-stable, so the
// same win32-x64.node loads in Electron's Node with no rebuild. Copy only what
// runs on Windows x64.
const sqliteSrc = realpathSync(
  dirname(
    createRequire(join(REPO_ROOT, "storage", "package.json")).resolve(
      "better-sqlite3/package.json",
    ),
  ),
);
const sqliteDest = join(bundleDir, "node_modules", "better-sqlite3");
mkdirSync(join(sqliteDest, "prebuilds"), { recursive: true });
cpSync(join(sqliteSrc, "lib"), join(sqliteDest, "lib"), { recursive: true });
cpSync(join(sqliteSrc, "package.json"), join(sqliteDest, "package.json"));
cpSync(join(sqliteSrc, "LICENSE"), join(sqliteDest, "LICENSE"));
cpSync(
  join(sqliteSrc, "prebuilds", "win32-x64.node"),
  join(sqliteDest, "prebuilds", "win32-x64.node"),
);

step("capture: PyInstaller");
const captureDir = join(REPO_ROOT, "capture");
run(
  join(captureDir, ".venv", "Scripts", "pyinstaller.exe"),
  ["timefold-capture.spec", "--noconfirm", "--clean", "--distpath", "dist", "--workpath", "build"],
  captureDir,
);

step("shell: bundle");
const shellDir = join(REPO_ROOT, "shell");
run(node, ["--import", "tsx", "scripts/bundle.ts"], shellDir);

step("installer: electron-builder");
const builderPkg = createRequire(join(shellDir, "package.json")).resolve(
  "electron-builder/package.json",
);
const builderBin = (JSON.parse(readFileSync(builderPkg, "utf8")) as { bin: Record<string, string> })
  .bin["electron-builder"];
if (builderBin === undefined) throw new Error("electron-builder has no CLI entry");
rmSync(join(shellDir, "release"), { recursive: true, force: true });
run(node, [join(dirname(builderPkg), builderBin), "--win", "nsis", "--x64"], shellDir);

process.stdout.write("\nInstaller written to shell/release/\n");
