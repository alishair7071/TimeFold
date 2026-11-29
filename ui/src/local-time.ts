/*
 * Epoch ms (UTC) to and from the viewer's local time. This file is the only
 * place local time exists; everything else passes epoch milliseconds around.
 *
 * That includes deciding what "today" means: the UI computes local midnight
 * and sends it to core as UTC. Core never guesses the timezone.
 */

// 24-hour clock regardless of locale, as in the design: "14:22:08" stays one
// fixed-width column, where "2:22:08 pm" would wrap and misalign.
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const clockFormat = new Intl.DateTimeFormat(undefined, {
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** "14:22:08" */
export function formatTime(epochMs: number): string {
  return timeFormat.format(new Date(epochMs));
}

/** "14:22" */
export function formatClock(epochMs: number): string {
  return clockFormat.format(new Date(epochMs));
}

/** "Thursday 27 November" */
export function formatDate(epochMs: number): string {
  return dayFormat.format(new Date(epochMs));
}

/** Equal for two timestamps on the same local calendar day. */
export function localDayKey(epochMs: number): string {
  const date = new Date(epochMs);
  return `${String(date.getFullYear())}-${String(date.getMonth())}-${String(date.getDate())}`;
}

/** "Today", "Yesterday" or "Thursday 27 November", relative to `nowMs`. */
export function formatDay(epochMs: number, nowMs: number): string {
  const day = localDayKey(epochMs);
  if (day === localDayKey(nowMs)) return "Today";
  const yesterday = new Date(nowMs);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === localDayKey(yesterday.getTime())) return "Yesterday";
  return formatDate(epochMs);
}

export interface TimeRange {
  from: number;
  to: number;
}

/** Local midnight → now. */
export function today(nowMs: number): TimeRange {
  const midnight = new Date(nowMs);
  midnight.setHours(0, 0, 0, 0);
  return { from: midnight.getTime(), to: nowMs };
}

/**
 * Yesterday's local midnight → the same clock time yesterday, for a fair
 * "vs yesterday". Built from calendar fields, not by subtracting 24 h, so it
 * stays right across a daylight-saving change.
 */
export function sameTimeYesterday(nowMs: number): TimeRange {
  const end = new Date(nowMs);
  end.setDate(end.getDate() - 1);
  const start = new Date(end);
  start.setHours(0, 0, 0, 0);
  return { from: start.getTime(), to: end.getTime() };
}

/** "Good morning" / "Good afternoon" / "Good evening", by local hour. */
export function greeting(nowMs: number): string {
  const hour = new Date(nowMs).getHours();
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
