import type { EventStore } from "@timefold/storage";
import type { Logger } from "pino";
import type { StoreWriter } from "./store-writer.js";

/** How stale a crashed run's end time can be, at worst. */
const HEARTBEAT_MS = 30_000;

/**
 * Refreshes this run's `last_alive_at` every 30 s: one UPDATE of one row, not a
 * new event.
 *
 * If core dies without a clean stop, the next start reads that timestamp (or
 * the run's newest event, if later) and writes the capture_stopped event this
 * run never got to write. Without it, shutting down at 18:00 and starting at
 * 09:00 would leave a 15-hour session. See docs/adr/0007.
 *
 * Returns a function that stops the heartbeat.
 */
export function startRunHeartbeat(
  store: Pick<EventStore, "markRunAlive">,
  writer: StoreWriter,
  runId: number,
  logger: Logger,
): () => void {
  const log = logger.child({ module: "run-heartbeat" });
  const timer = setInterval(() => {
    writer
      .run(() => {
        store.markRunAlive(runId, Date.now());
      })
      .catch((error: unknown) => {
        // One missed beat only makes a crash's end time up to 30 s less precise;
        // not worth taking core down for. Logged so a persistent failure shows.
        log.error({ err: error, runId }, "could not record heartbeat");
      });
  }, HEARTBEAT_MS);
  return () => {
    clearInterval(timer);
  };
}
