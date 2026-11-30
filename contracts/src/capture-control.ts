import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/*
 * Core to capture: JSON Lines on capture's stdin. The end of the stream still
 * means "exit".
 *
 * `ts` is core's clock. Capture stamps nothing it sends in answer earlier than
 * this: Python's clock on Windows can be up to 16 ms behind, and a focus event
 * dated just before the resume it answers would be lost inside the pause.
 */
const base = { v: z.literal(PROTOCOL_VERSION), ts: EpochMs };

/**
 * What to record. Capture records nothing before its first one, so no app you
 * excluded is ever seen by a capture that doesn't know yet.
 */
export const ConfigControl = z
  .strictObject({
    ...base,
    type: z.literal("config"),
    /** Executable file names in lower case, the built-in ones included. */
    excluded_apps: z.array(z.string()),
    text_reading: z.boolean(),
    pause_on_lock: z.boolean(),
  })
  .meta({ id: "ConfigControl", description: "What to record." });
export type ConfigControl = z.infer<typeof ConfigControl>;

/** Record nothing until `resume`. */
export const PauseControl = z
  .strictObject({ ...base, type: z.literal("pause") })
  .meta({ id: "PauseControl", description: "Record nothing until resume." });

export const ResumeControl = z
  .strictObject({ ...base, type: z.literal("resume") })
  .meta({ id: "ResumeControl", description: "Record again." });

/** Say which window is in front: history was deleted, its focus event included. */
export const RefocusControl = z
  .strictObject({ ...base, type: z.literal("refocus") })
  .meta({ id: "RefocusControl", description: "Re-send the current focus." });

export const CaptureControl = z
  .discriminatedUnion("type", [ConfigControl, PauseControl, ResumeControl, RefocusControl])
  .meta({ title: "CaptureControl", description: "One line of capture's stdin." });
export type CaptureControl = z.infer<typeof CaptureControl>;
