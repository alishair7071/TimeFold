/*
 * Turning a day and a clock time into a range to ask core for.
 *
 * Searching by time asks two different questions, and both are one range:
 *   a moment  "what was open at 14:22:08" → the single millisecond at 14:22:08
 *   a span    "what was open from 14:22 to 15:40" → everything overlapping it
 * A session is returned when it overlaps the range, so one millisecond is
 * enough to name the session that covers that instant.
 */

import type { TimeRange } from "./local-time";

export interface Clock {
  hours: number;
  minutes: number;
  seconds: number;
}

/** "14:22:08", or "14:22" with the seconds left off. Null if it isn't a time. */
export function parseClock(text: string): Clock | null {
  const parts = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (parts === null) return null;
  const [hours, minutes, seconds] = [parts[1], parts[2], parts[3] ?? "0"].map(Number);
  if (hours === undefined || minutes === undefined || seconds === undefined) return null;
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return { hours, minutes, seconds };
}

/**
 * That clock time on the local day `day` (a local midnight) starts.
 *
 * Built from calendar fields rather than by adding milliseconds to midnight, so
 * it stays the time you asked for on the days the clocks change.
 */
export function atClock(day: number, { hours, minutes, seconds }: Clock): number {
  const date = new Date(day);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hours,
    minutes,
    seconds,
  ).getTime();
}

/**
 * One instant, as a range core accepts: `to` is exclusive, so the shortest
 * range that still contains the instant is one millisecond long.
 */
export function momentRange(ts: number): TimeRange {
  return { from: ts, to: ts + 1 };
}

/** The two clock times on one day. Null when the second is not after the first. */
export function spanRange(day: number, from: Clock, to: Clock): TimeRange | null {
  const range = { from: atClock(day, from), to: atClock(day, to) };
  return range.to > range.from ? range : null;
}

/** "14:22:08", the value an `<input type="time" step="1">` holds. */
export function clockValue(epochMs: number): string {
  const date = new Date(epochMs);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
