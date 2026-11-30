import { z } from "zod";
import {
  CapturePausedEvent,
  CaptureResumedEvent,
  CaptureStartedEvent,
  CaptureStoppedEvent,
  HistoryGapEndEvent,
  HistoryGapStartEvent,
} from "./core-events.js";
import { checkExclusion, FocusEventFields } from "./focus-event.js";
import {
  IdleEndEvent,
  IdleStartEvent,
  SessionLockEvent,
  SessionUnlockEvent,
  SystemResumeEvent,
  SystemSuspendEvent,
} from "./presence-events.js";
import { TitleChangeEvent } from "./title-change-event.js";

/**
 * An event as it comes back out of storage and over the HTTP API.
 *
 * Capture's events lose the wire-protocol version `v` (it describes the stdout
 * stream, not the data) and gain the row `id`. Core's own events gain the `id`.
 *
 * Captured texts (text_snapshot) are not here: they live in their own table and
 * come back through search and snapshots.
 *
 * Phase 1 focus rows have no exe_path; they come back with `exe_path: null`,
 * which the focus schema already allows, so old history stays valid.
 */
const id = z.int().positive();
// Spelled out per type rather than through a generic helper: a helper typed
// over "any object schema" would erase the field types for consumers.
const noV = { v: true } as const;

export const StoredEvent = z.discriminatedUnion("type", [
  FocusEventFields.omit(noV).extend({ id }).superRefine(checkExclusion),
  TitleChangeEvent.omit(noV).extend({ id }),
  IdleStartEvent.omit(noV).extend({ id }),
  IdleEndEvent.omit(noV).extend({ id }),
  SessionLockEvent.omit(noV).extend({ id }),
  SessionUnlockEvent.omit(noV).extend({ id }),
  SystemSuspendEvent.omit(noV).extend({ id }),
  SystemResumeEvent.omit(noV).extend({ id }),
  CaptureStartedEvent.extend({ id }),
  CaptureStoppedEvent.extend({ id }),
  CapturePausedEvent.extend({ id }),
  CaptureResumedEvent.extend({ id }),
  HistoryGapStartEvent.extend({ id }),
  HistoryGapEndEvent.extend({ id }),
]);
export type StoredEvent = z.infer<typeof StoredEvent>;
