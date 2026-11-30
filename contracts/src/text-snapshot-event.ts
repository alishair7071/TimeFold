import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/**
 * Text visible in the foreground window, read through UI Automation after you
 * stayed on a page for a while (see capture's capture_scheduler.py).
 *
 * Passwords are never in it: password fields are skipped. A password you chose
 * to show is ordinary text to Windows, and can't be told apart.
 */
export const TextSnapshotEvent = z
  .strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal("text_snapshot"),
    ts: EpochMs,
    pid: z.int().nonnegative(),
    app: z.string().nullable(),
    exe_path: z.string().nullable(),
    title: z.string(),
    // Capture's cap is 30,000 characters, counted as Python does (code points).
    // JavaScript counts an emoji as two, hence the doubled limit here.
    text: z.string().min(1).max(60_000),
    text_hash: z.string().regex(/^[0-9a-f]{64}$/),
    char_count: z.int().positive(),
    /** A cap was hit, so there was more text than this. */
    truncated: z.boolean(),
  })
  .meta({ id: "TextSnapshotEvent", description: "Text visible in the foreground window." });

export type TextSnapshotEvent = z.infer<typeof TextSnapshotEvent>;
