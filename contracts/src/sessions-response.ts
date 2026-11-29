import { z } from "zod";
import { Session, SessionCursor } from "./session.js";

/**
 * Body of `GET /v1/sessions`. Newest first, or oldest first when `after` was
 * given. `nextCursor` continues in the same direction; null on the last page.
 */
export const SessionsResponse = z.strictObject({
  sessions: z.array(Session),
  nextCursor: SessionCursor.nullable(),
});

export type SessionsResponse = z.infer<typeof SessionsResponse>;
