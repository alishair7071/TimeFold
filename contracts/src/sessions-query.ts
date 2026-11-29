import { z } from "zod";
import { checkTimeRange, timeRangeShape } from "./time-range.js";

/** Query string of `GET /v1/sessions`. `cursor` is the previous page's `nextCursor`. */
export const SessionsQuery = z
  .strictObject({
    ...timeRangeShape,
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().min(1).optional(),
  })
  .superRefine(checkTimeRange);

export type SessionsQuery = z.infer<typeof SessionsQuery>;
