import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/**
 * Body of `GET /v1/status`.
 *
 * Exists so a dead capture process is distinguishable from an idle machine:
 * both produce no new events, only this tells them apart.
 */
export const StatusResponse = z.strictObject({
  captureRunning: z.boolean(),
  capturePid: z.int().positive().nullable(),
  restartCount: z.int().nonnegative(),
  /** When core last received a valid event from capture; null if never this run. */
  lastEventAt: EpochMs.nullable(),
  /** You paused reading text from the screen. Everything else is still recorded. */
  textReadingPaused: z.boolean(),
});

export type StatusResponse = z.infer<typeof StatusResponse>;
