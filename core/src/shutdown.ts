import type { Logger } from "pino";

export interface ShutdownStep {
  name: string;
  run: () => void | Promise<void>;
}

/**
 * Wires every way core can be asked to stop into one ordered, run-once shutdown.
 *
 * Triggers:
 * - stdin EOF: the primary signal. The launcher (shell or scripts/dev.ts) holds
 *   core's stdin open and closes it to quit. A launcher that dies also closes
 *   it. (A Node/Electron launcher on Windows goes further: libuv's kill-on-close
 *   job object terminates core outright, so there is no graceful path after a
 *   hard kill. WAL keeps the database safe, and the stale lock is replaced on
 *   next start. See docs/adr/0005.)
 * - SIGINT: Ctrl+C when you run core in a terminal.
 * - SIGTERM: kept for completeness. Note that on Windows, child.kill() does not
 *   send SIGTERM at all; it terminates the process outright, and no handler runs.
 *   That is why stdin EOF, not signals, is the real shutdown mechanism.
 *
 * Every step runs even if an earlier one fails, so the database still gets
 * closed when stopping capture throws. Failures are logged and turn the exit
 * code to 1.
 */
export function installShutdown(steps: ShutdownStep[], logger: Logger): (reason: string) => void {
  let started = false;

  const shutdown = (reason: string): void => {
    if (started) return;
    started = true;
    logger.info({ reason }, "shutting down");

    void (async () => {
      let exitCode = 0;
      for (const step of steps) {
        try {
          await step.run();
        } catch (error) {
          exitCode = 1;
          logger.error({ err: error, step: step.name }, "shutdown step failed");
        }
      }
      logger.info({ exitCode }, "shutdown complete");
      logger.flush();
      process.exit(exitCode);
    })();
  };

  process.stdin.on("end", () => shutdown("stdin closed"));
  // resume() puts stdin in flowing mode; without it 'end' never fires.
  process.stdin.resume();
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  return shutdown;
}
