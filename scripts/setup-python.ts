/**
 * Creates the two Python virtualenvs and installs pinned dependencies.
 *
 *   contracts/py/.venv  codegen only (datamodel-code-generator)
 *   capture/.venv       capture runtime + dev tools, with contracts and capture
 *                       installed editable so `python -m timefold_capture` works
 *
 * Uses the `py` launcher to pick Python 3.12 regardless of what `python` on PATH is.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

function run(command: string, args: string[], cwd: string): void {
  process.stdout.write(`> ${command} ${args.join(" ")}  (in ${cwd})\n`);
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} exited with ${String(result.status)}`);
  }
}

function ensureVenv(dir: string): string {
  const python = join(dir, ".venv", "Scripts", "python.exe");
  if (!existsSync(python)) run("py", ["-3.12", "-m", "venv", ".venv"], dir);
  run(python, ["-m", "pip", "install", "--upgrade", "pip"], dir);
  return python;
}

const contractsPy = join(root, "contracts", "py");
run(
  ensureVenv(contractsPy),
  ["-m", "pip", "install", "-r", "requirements-codegen.txt"],
  contractsPy,
);

const capture = join(root, "capture");
run(
  ensureVenv(capture),
  [
    "-m",
    "pip",
    "install",
    "-r",
    "requirements.txt",
    "-r",
    "requirements-dev.txt",
    "-e",
    "../contracts/py",
    "-e",
    ".",
  ],
  capture,
);

process.stdout.write("Python environments ready.\n");
