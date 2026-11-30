import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/** The fields alone, without the rule below: a schema with a rule can't be extended. */
export const FocusEventFields = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  type: z.literal("focus"),
  ts: EpochMs,
  /** Null only when excluded: a process id says which app it is while it runs. */
  pid: z.int().nonnegative().nullable(),
  app: z.string().nullable(),
  exe_path: z.string().nullable(),
  title: z.string().nullable(),
  /** You asked not to record this app. Everything that could name it is null. */
  excluded: z.boolean(),
});

/** An excluded focus names nothing; any other has at least a pid and a title. */
export function checkExclusion(
  { pid, app, exe_path, title, excluded }: Omit<z.infer<typeof FocusEventFields>, "v">,
  ctx: z.RefinementCtx,
): void {
  const valid = excluded
    ? pid === null && app === null && exe_path === null && title === null
    : pid !== null && title !== null;
  if (!valid) ctx.addIssue({ code: "custom", message: "excluded and the other fields disagree" });
}

/**
 * The foreground window changed, or capture re-states which window is in front
 * after a pause ends, when asked to, or when a still-loading UWP app turns out
 * to be a different process.
 *
 * `app` is the executable's file name (e.g. "chrome.exe") and `exe_path` its
 * full path. Both are null when the process could not be opened. That is rare:
 * PROCESS_QUERY_LIMITED_INFORMATION succeeds even against same-user elevated
 * processes, so null mostly means a protected system process. Null is modelled
 * honestly rather than filled with a made-up placeholder string.
 */
export const FocusEvent = FocusEventFields.superRefine(checkExclusion).meta({
  id: "FocusEvent",
  description: "The foreground window changed.",
});

export type FocusEvent = z.infer<typeof FocusEvent>;
