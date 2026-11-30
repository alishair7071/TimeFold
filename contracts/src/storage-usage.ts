import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/** Body of `GET /v1/storage`. */
export const StorageUsage = z.strictObject({
  /** Size of the database on disk. */
  databaseBytes: z.int().nonnegative(),
  limitBytes: z.int().positive(),
  /**
   * What the space is used for. Text includes its search index, which is about
   * three times the text. Null until measured: that reads the whole database, so
   * it happens in the background.
   */
  breakdown: z
    .strictObject({
      textBytes: z.int().nonnegative(),
      activityBytes: z.int().nonnegative(),
    })
    .nullable(),
  /** The first activity still kept; null when there is none. */
  oldestAt: EpochMs.nullable(),
  /** Old data is being deleted right now. */
  cleaning: z.boolean(),
});
export type StorageUsage = z.infer<typeof StorageUsage>;
