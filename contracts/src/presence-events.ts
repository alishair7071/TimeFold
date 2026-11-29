import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";
import { PROTOCOL_VERSION } from "./protocol-version.js";

/*
 * Presence: whether you are at the machine. Each pair opens and closes a pause.
 * Time inside any open pause is never counted as activity.
 *
 * These carry only a timestamp. Which window was in front is stated by the
 * focus event capture sends right after every *_end / unlock / resume.
 */

function presenceEvent<T extends string>(type: T, id: string, description: string) {
  return z
    .strictObject({ v: z.literal(PROTOCOL_VERSION), type: z.literal(type), ts: EpochMs })
    .meta({ id, description });
}

/**
 * `ts` is the moment of your last input, not the moment capture noticed (up to
 * 65 s later): the idle time starts when you stopped, not when it was detected.
 */
export const IdleStartEvent = presenceEvent(
  "idle_start",
  "IdleStartEvent",
  "No keyboard or mouse input for the idle threshold. ts = time of the last input.",
);
export const IdleEndEvent = presenceEvent(
  "idle_end",
  "IdleEndEvent",
  "Input resumed after idle_start. ts = time of that input.",
);
export const SessionLockEvent = presenceEvent(
  "session_lock",
  "SessionLockEvent",
  "The Windows session was locked.",
);
export const SessionUnlockEvent = presenceEvent(
  "session_unlock",
  "SessionUnlockEvent",
  "The Windows session was unlocked.",
);
export const SystemSuspendEvent = presenceEvent(
  "system_suspend",
  "SystemSuspendEvent",
  "The machine is going to sleep or hibernate.",
);
export const SystemResumeEvent = presenceEvent(
  "system_resume",
  "SystemResumeEvent",
  "The machine woke up.",
);

export type IdleStartEvent = z.infer<typeof IdleStartEvent>;
export type IdleEndEvent = z.infer<typeof IdleEndEvent>;
export type SessionLockEvent = z.infer<typeof SessionLockEvent>;
export type SessionUnlockEvent = z.infer<typeof SessionUnlockEvent>;
export type SystemSuspendEvent = z.infer<typeof SystemSuspendEvent>;
export type SystemResumeEvent = z.infer<typeof SystemResumeEvent>;
