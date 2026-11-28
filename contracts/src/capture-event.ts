import { z } from "zod";
import { FocusEvent } from "./focus-event.js";

/**
 * Every line capture writes to stdout is exactly one of these.
 *
 * A discriminated union even with one member: adding an event type later is one
 * new schema file plus one entry in this array, and every consumer that switches
 * on `type` gets a compile error until it handles the new case.
 */
export const CaptureEvent = z
  .discriminatedUnion("type", [FocusEvent])
  .meta({ title: "CaptureEvent", description: "One line of capture's stdout." });

export type CaptureEvent = z.infer<typeof CaptureEvent>;
