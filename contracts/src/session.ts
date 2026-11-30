import { z } from "zod";
import { appRefShape } from "./app-ref.js";
import { EpochMs } from "./epoch-ms.js";

/**
 * A stretch of time one window was in front while you were present.
 *
 * Derived, never stored: storage computes sessions from the event log when
 * asked (see storage/src/session-queries.ts for the rules). `id` is the id of
 * the focus event that started it.
 *
 * `start`, `end` and `durationMs` are this range's share: a session crossing
 * midnight appears on both days with the right part on each. `startedAt` and
 * `endedAt` are the real times, the same whichever day you ask about.
 */
export const Session = z.strictObject({
  id: z.int().positive(),
  ...appRefShape,
  title: z.string(),
  start: EpochMs,
  end: EpochMs,
  durationMs: z.int().nonnegative(),
  startedAt: EpochMs,
  /** Null while the session is still going on. */
  endedAt: EpochMs.nullable(),
  /**
   * No pause (idle, lock, sleep, capture stopped) between this session and the
   * one before it: at most visits too short to count. False for the first
   * session of a range, whose predecessor may lie outside it.
   */
  followsPrevious: z.boolean(),
});

export type Session = z.infer<typeof Session>;

/**
 * A position in the session order: "<startedAt>:<id>". Unlike event cursors it
 * is not opaque, so the UI can also point between sessions: "T:0" is just
 * before anything that started at T.
 */
export const SessionCursor = z
  .string()
  .regex(/^\d{1,16}:\d{1,16}$/, 'expected "<startedAt>:<id>"')
  .refine((raw) => raw.split(":").every((part) => Number.isSafeInteger(Number(part))), {
    error: "number too large",
  });
