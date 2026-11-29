import { z } from "zod";
import { Session } from "./session.js";

/** Body of `GET /v1/sessions`: newest first. `nextCursor` is null on the last page. */
export const SessionsResponse = z.strictObject({
  sessions: z.array(Session),
  nextCursor: z.string().nullable(),
});

export type SessionsResponse = z.infer<typeof SessionsResponse>;
