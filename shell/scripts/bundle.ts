/**
 * Bundles the shell's main process and preload script with esbuild.
 *
 * Bundling (rather than shipping node_modules) means the installed app carries
 * no dependency tree for the shell at all: contracts and zod are inlined, and
 * electron is provided by the runtime itself.
 *
 * The preload is CommonJS because Electron's sandboxed preloads can't be ES modules.
 */
import { resolve } from "node:path";
import { build, type BuildOptions } from "esbuild";

const shellRoot = resolve(import.meta.dirname, "..");

const common: BuildOptions = {
  bundle: true,
  platform: "node",
  target: "node24",
  external: ["electron"],
  sourcemap: true,
  logLevel: "warning",
};

await Promise.all([
  build({
    ...common,
    entryPoints: [resolve(shellRoot, "src/main.ts")],
    outfile: resolve(shellRoot, "dist/main.js"),
    format: "esm",
  }),
  build({
    ...common,
    entryPoints: [resolve(shellRoot, "src/preload.ts")],
    outfile: resolve(shellRoot, "dist/preload.cjs"),
    format: "cjs",
  }),
]);
