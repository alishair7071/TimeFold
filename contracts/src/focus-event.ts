import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/**
 * The foreground window changed.
 *
 * `app` is the executable's file name (e.g. "chrome.exe"), or null when the
 * process could not be opened. That is rare: PROCESS_QUERY_LIMITED_INFORMATION
 * succeeds even against same-user elevated processes, so null mostly means a
 * protected system process. Null is modelled honestly rather than filled with a
 * made-up placeholder string.
 */
export const FocusEvent = z
  .strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("focus"),
    ts: EpochMs,
    pid: z.int().nonnegative(),
    app: z.string().nullable(),
    title: z.string(),
  })
  .meta({ id: "FocusEvent", description: "The foreground window changed." });

export type FocusEvent = z.infer<typeof FocusEvent>;
