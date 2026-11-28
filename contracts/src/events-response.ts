import { z } from "zod";
import { StoredEvent } from "./stored-event.js";

/** Body of `GET /v1/events`: newest first. `nextCursor` is null on the last page. */
export const EventsResponse = z.strictObject({
  events: z.array(StoredEvent),
  nextCursor: z.string().nullable(),
});

export type EventsResponse = z.infer<typeof EventsResponse>;
