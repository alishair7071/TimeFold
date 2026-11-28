/**
 * pino-roll ships no TypeScript declarations. This declares only the options
 * core-logger.ts uses, taken from the JSDoc in pino-roll.js (v4.0.0). If a
 * future version ships its own types, delete this file.
 */
declare module "pino-roll" {
  import type { DestinationStream } from "pino";

  interface PinoRollOptions {
    /** Base path; a number (and the extension) is appended per file. */
    file: string;
    /** e.g. "5m". Numbers are megabytes. */
    size?: string | number;
    extension?: string;
    /** `count`: rotated files kept in addition to the current one. */
    limit?: { count?: number; removeOtherLogFiles?: boolean };
    mkdir?: boolean;
  }

  /** Resolves to a SonicBoom stream, which pino accepts as a destination. */
  export default function roll(options: PinoRollOptions): Promise<DestinationStream>;
}
