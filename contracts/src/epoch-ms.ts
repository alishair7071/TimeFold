import { z } from "zod";

/**
 * A point in time as integer milliseconds since the Unix epoch, UTC.
 *
 * Every timestamp in TimeFold uses this — capture output, SQLite rows, API
 * payloads. Local time exists only at render. A laptop crosses timezones and DST
 * changes; storing local time would silently scramble timeline ordering.
 */
export const EpochMs = z.int().nonnegative();
export type EpochMs = z.infer<typeof EpochMs>;
