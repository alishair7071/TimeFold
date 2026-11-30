import { z } from "zod";
import { FocusEvent } from "./focus-event.js";
import {
  IdleEndEvent,
  IdleStartEvent,
  SessionLockEvent,
  SessionUnlockEvent,
  SystemResumeEvent,
  SystemSuspendEvent,
} from "./presence-events.js";
import { TextSnapshotEvent } from "./text-snapshot-event.js";
import { TitleChangeEvent } from "./title-change-event.js";

/**
 * Every line capture writes to stdout is exactly one of these.
 *
 * Adding an event type is one new schema plus one entry in this array, and every
 * consumer that switches on `type` gets a compile error until it handles it.
 *
 * capture_started, capture_paused and the like are deliberately absent: core writes those
 * itself (see core-events.ts). Capture can't report its own crash.
 */
export const CaptureEvent = z
  .discriminatedUnion("type", [
    FocusEvent,
    TitleChangeEvent,
    IdleStartEvent,
    IdleEndEvent,
    SessionLockEvent,
    SessionUnlockEvent,
    SystemSuspendEvent,
    SystemResumeEvent,
    TextSnapshotEvent,
  ])
  .meta({ title: "CaptureEvent", description: "One line of capture's stdout." });

export type CaptureEvent = z.infer<typeof CaptureEvent>;
