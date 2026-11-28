import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const LockContents = z.object({
  pid: z.int().positive(),
  startedAt: z.string(),
  execPath: z.string(),
});
type LockContents = z.infer<typeof LockContents>;

export class DataDirLockedError extends Error {
  override readonly name = "DataDirLockedError";
}

export interface DataDirLock {
  release(): void;
}

/**
 * Ensures only one core writes to a data directory at a time.
 *
 * Two cores on one database would each spawn a capture and double-write every
 * event. A PID lockfile is used instead of SQLite's exclusive locking mode so
 * the database stays readable by other tools (a SQLite client) while core runs.
 *
 * A lockfile whose PID is no longer running is stale (core was killed hard) and
 * is replaced. PID reuse could in theory make a stale lock look live; the error
 * message names the PID and executable so you can check.
 */
export function acquireDataDirLock(dataDir: string): DataDirLock {
  const path = join(dataDir, "core.lock");
  const mine: LockContents = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    execPath: process.execPath,
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      // "wx": create, fail if it exists. Atomic on the filesystem, so two cores
      // starting at the same instant can't both succeed.
      const fd = openSync(path, "wx");
      writeSync(fd, JSON.stringify(mine));
      closeSync(fd);
      return { release: () => releaseIfMine(path) };
    } catch (error) {
      if (!isErrnoCode(error, "EEXIST")) throw error;
    }

    const holder = readLock(path);
    if (holder !== null && isProcessAlive(holder.pid)) {
      throw new DataDirLockedError(
        `Data directory ${dataDir} is already in use by another TimeFold core ` +
          `(pid ${String(holder.pid)}, ${holder.execPath}, started ${holder.startedAt}). ` +
          "Quit that instance first.",
      );
    }
    // Stale or unreadable lock: its owner is gone. Remove it and retry once.
    unlinkSync(path);
  }
  throw new DataDirLockedError(`Could not acquire ${path} after removing a stale lock.`);
}

function readLock(path: string): LockContents | null {
  try {
    const parsed = LockContents.safeParse(JSON.parse(readFileSync(path, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    // Unparseable JSON (a core died mid-write) counts as stale; I/O errors don't.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function releaseIfMine(path: string): void {
  const holder = readLock(path);
  if (holder?.pid === process.pid) unlinkSync(path);
}

function isProcessAlive(pid: number): boolean {
  try {
    // Signal 0 sends nothing; it only checks the process exists. Works on Windows.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else, so it is alive.
    if (isErrnoCode(error, "EPERM")) return true;
    if (isErrnoCode(error, "ESRCH")) return false;
    throw error;
  }
}

function isErrnoCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}
