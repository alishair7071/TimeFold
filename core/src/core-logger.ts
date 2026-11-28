import { join } from "node:path";
import pino, { type Logger } from "pino";
import roll from "pino-roll";
import type { CoreConfig } from "./core-config.js";

/**
 * Structured JSON-lines logging to `<dataDir>/logs/core.N.log` (rotated at 5 MB,
 * last 3 kept) plus warnings and above on stderr.
 *
 * Never stdout. Core's stdout carries exactly one line, the handshake, which the
 * shell parses; a log line there would be read as a corrupt handshake.
 *
 * pino-roll is used as a plain stream on the main thread rather than as a pino
 * "transport", because transports run in worker threads that load files by
 * path at runtime, which breaks once core is bundled into a single file.
 */
export async function createCoreLogger(config: CoreConfig): Promise<Logger> {
  const file = await roll({
    file: join(config.dataDir, "logs", "core"),
    extension: ".log",
    size: "5m",
    limit: { count: 3 },
    mkdir: true,
  });

  return pino(
    { level: config.logLevel, base: { component: "core", pid: process.pid } },
    pino.multistream([
      { level: config.logLevel, stream: file },
      { level: "warn", stream: pino.destination({ fd: 2, sync: true }) },
    ]),
  );
}
