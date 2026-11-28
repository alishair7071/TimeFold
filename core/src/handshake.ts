import { CoreHandshake, PROTOCOL_VERSION } from "@timefold/contracts";

/**
 * Writes the handshake: the first, last, and only line core ever puts on stdout.
 *
 * Core's stdout is a protocol, exactly like capture's. The shell reads its first
 * line and parses it as a CoreHandshake. Any other write to stdout, before or
 * after, is a protocol violation, which is why logging goes to a file and
 * stderr only and why console.log is banned by lint.
 */
export function writeHandshake(apiBaseUrl: string, token: string): void {
  const handshake = CoreHandshake.parse({
    v: PROTOCOL_VERSION,
    type: "core-ready",
    apiBaseUrl,
    token,
  });
  process.stdout.write(`${JSON.stringify(handshake)}\n`);
}
