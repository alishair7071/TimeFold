import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

export interface RequestGuardOptions {
  token: string;
  /** Exact Host header expected, e.g. "127.0.0.1:53211". Known only after listen(). */
  expectedHost: () => string;
  allowedOrigins: readonly string[];
}

/**
 * Runs before every request, including ones that match no route. Three checks,
 * in order:
 *
 * 1. Host must be exactly the address core bound to. This defeats DNS
 *    rebinding, where a malicious site points its own hostname at 127.0.0.1 so
 *    the browser treats requests to core as same-origin to the attacker.
 * 2. Origin, if present, must be allowlisted. Browsers always send it on
 *    cross-origin requests; curl and other local tools send none. Allowed
 *    origins get CORS headers, and preflights are answered here, before the
 *    token check, because browsers never attach Authorization to a preflight.
 * 3. A bearer token. Anything on this machine can reach 127.0.0.1; only the
 *    launcher of this core knows the token.
 */
export function installRequestGuard(app: FastifyInstance, options: RequestGuardOptions): void {
  const expectedDigest = digest(options.token);
  const allowedOrigins = new Set(options.allowedOrigins);

  app.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.host !== options.expectedHost()) {
      return reply.code(403).send({ error: "unexpected Host header" });
    }

    const origin = request.headers.origin;
    if (origin !== undefined) {
      if (!allowedOrigins.has(origin)) {
        return reply.code(403).send({ error: "origin not allowed" });
      }
      reply.header("Access-Control-Allow-Origin", origin).header("Vary", "Origin");
      if (request.method === "OPTIONS") {
        return reply
          .code(204)
          .header("Access-Control-Allow-Methods", "GET, POST, PUT")
          .header("Access-Control-Allow-Headers", "Authorization, Content-Type")
          .header("Access-Control-Max-Age", "600")
          .send();
      }
    }

    const header = request.headers.authorization;
    const presented = header?.startsWith("Bearer ") === true ? header.slice(7) : null;
    // Compare fixed-length digests in constant time, so response timing reveals
    // nothing about how many leading characters of a guess were right.
    if (presented === null || !timingSafeEqual(digest(presented), expectedDigest)) {
      return reply
        .code(401)
        .header("WWW-Authenticate", "Bearer")
        .send({ error: "missing or invalid bearer token" });
    }
    return undefined;
  });
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}
