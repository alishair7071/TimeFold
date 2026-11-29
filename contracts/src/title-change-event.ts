import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/**
 * The title of the current foreground window changed (a new tab, another file
 * in the editor). Same window, so it does not start a new session.
 *
 * Capture debounces these (see capture's title_debouncer.py): a window whose
 * title changes many times a second produces at most one event per settle, and
 * at least one every 10 s while it keeps changing.
 *
 * Carries the full identity, not just the title, so each row stands on its own
 * without joining back to the focus event before it.
 */
export const TitleChangeEvent = z
  .strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("title_change"),
    ts: EpochMs,
    pid: z.int().nonnegative(),
    app: z.string().nullable(),
    exe_path: z.string().nullable(),
    title: z.string(),
  })
  .meta({
    id: "TitleChangeEvent",
    description: "The title of the current foreground window changed.",
  });

export type TitleChangeEvent = z.infer<typeof TitleChangeEvent>;
