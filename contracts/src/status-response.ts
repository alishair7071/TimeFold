import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { Pause } from "./pause.js";

/**
 * Body of `GET /v1/status`.
 *
 * Exists so a dead capture process is distinguishable from an idle machine:
 * both produce no new events, only this tells them apart.
 */
export const StatusResponse = z.strictObject({
  captureRunning: z.boolean(),
  capturePid: z.int().positive().nullable(),
  /** When the running capture process was started. */
  captureSince: EpochMs.nullable(),
  restartCount: z.int().nonnegative(),
  /** When core last received a valid event from capture; null if never this run. */
  lastEventAt: EpochMs.nullable(),
  /** Off: text on screen isn't read. Everything else is still recorded. */
  textReadingEnabled: z.boolean(),
  /** You paused recording; null while recording. */
  pause: Pause.nullable(),
  /** Why the saved settings can't be read, in which case nothing is recorded. */
  settingsError: z.string().nullable(),
});

export type StatusResponse = z.infer<typeof StatusResponse>;
