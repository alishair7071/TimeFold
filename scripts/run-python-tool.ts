/**
 * Runs a tool from a folder's own virtualenv: `tsx scripts/run-python-tool.ts <folder> <tool> [args...]`.
 *
 * Each Python folder owns its venv (capture/.venv, contracts/py/.venv) so neither
 * depends on what the other has installed. This script just saves typing the
 * `.venv/Scripts/<tool>.exe` path in package.json scripts.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const [folder, tool, ...args] = process.argv.slice(2);
if (folder === undefined || tool === undefined) {
  process.stderr.write("usage: run-python-tool.ts <folder> <tool> [args...]\n");
  process.exit(2);
}

const cwd = resolve(import.meta.dirname, "..", folder);
const exe = join(cwd, ".venv", "Scripts", `${tool}.exe`);
if (!existsSync(exe)) {
  process.stderr.write(`${exe} not found. Run \`pnpm py:setup\` first.\n`);
  process.exit(2);
}

const result = spawnSync(exe, args, { cwd, stdio: "inherit" });
if (result.error !== undefined) throw result.error;
process.exit(result.status ?? 1);
