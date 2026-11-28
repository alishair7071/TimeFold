import { z } from "zod";

/**
 * Query string of `GET /v1/events`. Values arrive as strings, hence coercion.
 *
 * `cursor` is opaque to clients: pass back the `nextCursor` of the previous page.
 */
export const EventsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().min(1).optional(),
});

export type EventsQuery = z.infer<typeof EventsQuery>;
