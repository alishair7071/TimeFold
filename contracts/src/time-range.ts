import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/** Longest range the duration queries accept, for now. */
export const MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;

/**
 * `from` (inclusive) and `to` (exclusive), both UTC epoch ms.
 *
 * The UI decides what "today" means (local midnight to now) and sends UTC.
 * Core never guesses the user's timezone.
 */
export const timeRangeShape = {
  from: z.coerce.number().pipe(EpochMs),
  to: z.coerce.number().pipe(EpochMs),
};

export function checkTimeRange(range: { from: number; to: number }, ctx: z.RefinementCtx): void {
  if (range.to <= range.from) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "`to` must be after `from`" });
  } else if (range.to - range.from > MAX_RANGE_MS) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "range must be 31 days or less" });
  }
}

/** Query string of `GET /v1/summary`. */
export const SummaryQuery = z.strictObject(timeRangeShape).superRefine(checkTimeRange);
export type SummaryQuery = z.infer<typeof SummaryQuery>;
