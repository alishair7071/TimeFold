import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/**
 * A stretch of time one window was in front while you were present.
 *
 * Derived, never stored: storage computes sessions from the event log when
 * asked (see storage/src/session-queries.ts for the rules). `start` and `end`
 * are clipped to the requested range, and `id` is the id of the focus event
 * that started it.
 */
export const Session = z.strictObject({
  id: z.int().positive(),
  app: z.string().nullable(),
  title: z.string(),
  start: EpochMs,
  end: EpochMs,
  durationMs: z.int().nonnegative(),
});

export type Session = z.infer<typeof Session>;
