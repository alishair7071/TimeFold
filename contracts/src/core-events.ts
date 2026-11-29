import { z } from "zod";
import type { CaptureEvent } from "./capture-event.js";
import { EpochMs } from "./epoch-ms.js";

/*
 * Events core writes into the event log itself. They are not part of capture's
 * stdout protocol (no `v`), because they describe capture from the outside.
 *
 * Together they bracket every capture run, so the duration query can end a
 * session when capture stops, whether it stopped cleanly or not.
 */

/** Core spawned a capture process. */
export const CaptureStartedEvent = z.strictObject({
  type: z.literal("capture_started"),
  ts: EpochMs,
  pid: z.int().positive(),
});

/**
 * A capture process stopped, for any reason.
 *
 * `pid` is null for the stop core writes on startup on behalf of a previous run
 * that died without one (the app was killed, the PC lost power). Its `ts` is the
 * last moment that run was known to be alive. See storage's `runs` table.
 */
export const CaptureStoppedEvent = z.strictObject({
  type: z.literal("capture_stopped"),
  ts: EpochMs,
  pid: z.int().positive().nullable(),
});

export type CaptureStartedEvent = z.infer<typeof CaptureStartedEvent>;
export type CaptureStoppedEvent = z.infer<typeof CaptureStoppedEvent>;

/** Anything core hands to storage to write: capture's events and its own. */
export type NewEvent = CaptureEvent | CaptureStartedEvent | CaptureStoppedEvent;
