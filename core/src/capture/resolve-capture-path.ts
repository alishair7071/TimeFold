import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** How to run the capture program; callers add their own arguments. */
export interface CaptureCommand {
  command: string;
  args: string[];
}

/**
 * The single place that knows how to find the capture process.
 *
 * Packaged: the shell passes `--capture-bin`, the PyInstaller-built
 * `timefold-capture.exe` under Electron's resources directory. No Python is
 * installed on the user's machine; the exe carries its own interpreter.
 *
 * Development: no `--capture-bin`, so run the package straight from the repo's
 * venv. This branch assumes core is running from source inside the repo, which
 * is only ever true in development.
 *
 * When capture is rewritten in Rust, only this function changes.
 */
export function resolveCapturePath(captureBin: string | undefined): CaptureCommand {
  if (captureBin !== undefined) return { command: captureBin, args: [] };

  const venvPython = fileURLToPath(
    new URL("../../../capture/.venv/Scripts/python.exe", import.meta.url),
  );
  if (!existsSync(venvPython)) {
    throw new Error(`Capture venv not found at ${venvPython}. Run \`pnpm py:setup\` first.`);
  }
  return { command: venvPython, args: ["-m", "timefold_capture"] };
}
