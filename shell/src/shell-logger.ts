import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const MAX_BYTES = 5 * 1024 * 1024;
const KEEP_ROTATED = 3;

type Level = "info" | "warn" | "error";
export type ShellLogger = Record<Level, (msg: string, fields?: Record<string, unknown>) => void>;

/**
 * JSON-lines file logger with size rotation: shell.log, shell.1.log ... shell.3.log.
 *
 * Hand-rolled rather than pino so the shell has zero runtime dependencies. The
 * shell logs a few dozen lines per session, so synchronous appends cost nothing.
 */
export function createShellLogger(dataDir: string): ShellLogger {
  const dir = join(dataDir, "logs");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "shell.log");

  const rotateIfNeeded = (): void => {
    if (!existsSync(file) || statSync(file).size < MAX_BYTES) return;
    rmSync(join(dir, `shell.${String(KEEP_ROTATED)}.log`), { force: true });
    for (let n = KEEP_ROTATED - 1; n >= 1; n -= 1) {
      const from = join(dir, `shell.${String(n)}.log`);
      if (existsSync(from)) renameSync(from, join(dir, `shell.${String(n + 1)}.log`));
    }
    renameSync(file, join(dir, "shell.1.log"));
  };

  const write =
    (level: Level) =>
    (msg: string, fields: Record<string, unknown> = {}): void => {
      rotateIfNeeded();
      // Fixed fields go last so a caller's field can never overwrite them.
      const entry = { ...fields, ts: Date.now(), level, component: "shell", pid: process.pid, msg };
      appendFileSync(file, `${JSON.stringify(entry, errorReplacer)}\n`);
    };

  return { info: write("info"), warn: write("warn"), error: write("error") };
}

/** Error objects stringify to {} by default; keep their message and stack. */
function errorReplacer(_key: string, value: unknown): unknown {
  return value instanceof Error
    ? { name: value.name, message: value.message, stack: value.stack }
    : value;
}
