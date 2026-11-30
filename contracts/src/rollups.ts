import { z } from "zod";
import { AppRef, appRefShape } from "./app-ref.js";
import { EpochMs } from "./epoch-ms.js";
import { MAX_RANGE_MS } from "./time-range.js";

/** Apps named individually in a rollup; everything else is added up as "other". */
export const ROLLUP_TOP_APPS = 6;

/**
 * Body of `POST /v1/rollups`: ascending UTC ms, making boundaries - 1 intervals.
 *
 * The UI sends local hours or local midnights as explicit instants, so 23- and
 * 25-hour days just have fewer or more boundaries. Core never learns the
 * timezone. POST because 200 timestamps don't belong in a URL.
 */
export const RollupsRequest = z
  .strictObject({ boundaries: z.array(EpochMs).min(2).max(200) })
  .superRefine(({ boundaries }, ctx) => {
    if (boundaries.some((value, i) => i > 0 && value <= (boundaries[i - 1] ?? 0))) {
      ctx.addIssue({ code: "custom", path: ["boundaries"], message: "must be strictly ascending" });
    }
    if ((boundaries.at(-1) ?? 0) - (boundaries[0] ?? 0) > MAX_RANGE_MS) {
      ctx.addIssue({
        code: "custom",
        path: ["boundaries"],
        message: "range must be 31 days or less",
      });
    }
  });
export type RollupsRequest = z.infer<typeof RollupsRequest>;

export const RollupInterval = z.strictObject({
  from: EpochMs,
  to: EpochMs,
  activeMs: z.int().nonnegative(),
  /** Sessions overlapping this interval. One crossing a boundary counts on both sides. */
  sessionCount: z.int().nonnegative(),
  /** This interval's time for each of the response's `topApps` it contains. */
  apps: z.array(z.strictObject({ ...appRefShape, activeMs: z.int().positive() })),
  otherMs: z.int().nonnegative(),
});
export type RollupInterval = z.infer<typeof RollupInterval>;

/**
 * `topApps` is chosen once over the whole request, largest first, so an app
 * means the same thing in every interval.
 */
export const RollupsResponse = z.strictObject({
  topApps: z.array(AppRef).max(ROLLUP_TOP_APPS),
  intervals: z.array(RollupInterval),
});
export type RollupsResponse = z.infer<typeof RollupsResponse>;
