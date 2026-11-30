import { z } from "zod";
import { appRefShape } from "./app-ref.js";
import { EpochMs } from "./epoch-ms.js";
import { Session } from "./session.js";

export const AppTotal = z.strictObject({
  /** All private apps are one entry, and so are all that Windows wouldn't name. */
  ...appRefShape,
  activeMs: z.int().nonnegative(),
  sessionCount: z.int().positive(),
});
export type AppTotal = z.infer<typeof AppTotal>;

/** Body of `GET /v1/summary`. */
export const SummaryResponse = z.strictObject({
  from: EpochMs,
  /** Capped at the time of the request: an open session never runs into the future. */
  to: EpochMs,
  activeMs: z.int().nonnegative(),
  appCount: z.int().nonnegative(),
  /** Sessions that began straight after another one (not after a pause or restart). */
  switchCount: z.int().nonnegative(),
  /** Largest first. */
  apps: z.array(AppTotal),
  longestSession: Session.nullable(),
});

export type SummaryResponse = z.infer<typeof SummaryResponse>;
