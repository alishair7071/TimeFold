import { z } from "zod";
import type { CaptureEvent } from "./capture-event.js";
import { EpochMs } from "./epoch-ms.js";

/*
 * Events core writes into the event log itself. They are not part of capture's
 * stdout protocol (no `v`), because they describe capture from the outside.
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

/** You paused recording. Outlives restarts, unlike every other pause. */
export const CapturePausedEvent = z.strictObject({
  type: z.literal("capture_paused"),
  ts: EpochMs,
});

/**
 * Recording goes on. Ends idle, lock and sleep too: capture stayed silent about
 * them during the pause, and restates right after this whichever still apply.
 */
export const CaptureResumedEvent = z.strictObject({
  type: z.literal("capture_resumed"),
  ts: EpochMs,
});

/**
 * History was deleted from here to the gap's end. Without it, the session before
 * the deleted part would seem to go on until the next focus event.
 */
export const HistoryGapStartEvent = z.strictObject({
  type: z.literal("history_gap_start"),
  ts: EpochMs,
});

/** Just before what is left. Written by storage only, together with the start. */
export const HistoryGapEndEvent = z.strictObject({
  type: z.literal("history_gap_end"),
  ts: EpochMs,
});

export type CaptureStartedEvent = z.infer<typeof CaptureStartedEvent>;
export type CaptureStoppedEvent = z.infer<typeof CaptureStoppedEvent>;
export type CapturePausedEvent = z.infer<typeof CapturePausedEvent>;
export type CaptureResumedEvent = z.infer<typeof CaptureResumedEvent>;
export type HistoryGapStartEvent = z.infer<typeof HistoryGapStartEvent>;
export type HistoryGapEndEvent = z.infer<typeof HistoryGapEndEvent>;

/** Anything storage can write: capture's events and core's own. */
export type NewEvent =
  | CaptureEvent
  | CaptureStartedEvent
  | CaptureStoppedEvent
  | CapturePausedEvent
  | CaptureResumedEvent
  | HistoryGapStartEvent
  | HistoryGapEndEvent;
