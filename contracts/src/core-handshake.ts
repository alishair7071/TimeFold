import { z } from "zod";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/**
 * The one and only line core ever writes to stdout, once it is listening.
 *
 * `apiBaseUrl` is the exact origin core bound to. Clients must use it verbatim:
 * core's Host-header check compares against this spelling, so a client that
 * swapped in "localhost" for "127.0.0.1" would be rejected.
 */
export const CoreHandshake = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  type: z.literal("core-ready"),
  apiBaseUrl: z.url({ protocol: /^http$/ }),
  token: z.string().min(32),
});

export type CoreHandshake = z.infer<typeof CoreHandshake>;
