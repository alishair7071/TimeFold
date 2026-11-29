import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/**
 * The foreground window changed, or capture re-states which window is in front
 * after a pause ends (idle_end, session_unlock, system_resume) or when a
 * still-loading UWP app turns out to be a different process.
 *
 * `app` is the executable's file name (e.g. "chrome.exe") and `exe_path` its
 * full path. Both are null when the process could not be opened. That is rare:
 * PROCESS_QUERY_LIMITED_INFORMATION succeeds even against same-user elevated
 * processes, so null mostly means a protected system process. Null is modelled
 * honestly rather than filled with a made-up placeholder string.
 */
export const FocusEvent = z
  .strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("focus"),
    ts: EpochMs,
    pid: z.int().nonnegative(),
    app: z.string().nullable(),
    exe_path: z.string().nullable(),
    title: z.string(),
  })
  .meta({ id: "FocusEvent", description: "The foreground window changed." });

export type FocusEvent = z.infer<typeof FocusEvent>;
