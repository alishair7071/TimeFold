import { z } from "zod";
import { SessionCursor } from "./session.js";
import { checkTimeRange, timeRangeShape } from "./time-range.js";

/**
 * Query string of `GET /v1/sessions`.
 *
 * `before` (or neither cursor): newest first. `after`: oldest first, so a limit
 * of 1 is the very next session. `app` is an executable file name; an empty
 * string means sessions whose process could not be read.
 */
export const SessionsQuery = z
  .strictObject({
    ...timeRangeShape,
    // High enough for every session of a very busy day in one request. Each
    // page would otherwise recompute the whole day.
    limit: z.coerce.number().int().min(1).max(20_000).default(50),
    app: z.string().optional(),
    before: SessionCursor.optional(),
    after: SessionCursor.optional(),
  })
  .superRefine((query, ctx) => {
    checkTimeRange(query, ctx);
    if (query.before !== undefined && query.after !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["after"],
        message: "use `before` or `after`, not both",
      });
    }
  });

export type SessionsQuery = z.infer<typeof SessionsQuery>;
