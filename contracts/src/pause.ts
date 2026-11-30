import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/** Longest pause with an end; anything longer is "until resumed". */
const MAX_PAUSE_MS = 24 * 60 * 60 * 1000;

/** Body of `POST /v1/pause`. `durationMs: null` is until resumed. */
export const PauseRequest = z.strictObject({
  durationMs: z.int().positive().max(MAX_PAUSE_MS).nullable(),
});
export type PauseRequest = z.infer<typeof PauseRequest>;

/** A pause under way. `until: null` is until resumed. */
export const Pause = z.strictObject({ since: EpochMs, until: EpochMs.nullable() });
export type Pause = z.infer<typeof Pause>;

/** Answer of `POST /v1/pause` and `POST /v1/resume`. */
export const PauseResponse = z.strictObject({ pause: Pause.nullable() });
export type PauseResponse = z.infer<typeof PauseResponse>;
