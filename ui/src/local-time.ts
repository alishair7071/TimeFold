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

const shortDateFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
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

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short" });

/** "Nov" */
export function formatMonth(epochMs: number): string {
  return monthFormat.format(new Date(epochMs));
}

/** "Today, 14:22", "Yesterday, 14:22" or "Thu 27 Nov, 14:22", relative to `nowMs`. */
export function formatMoment(epochMs: number, nowMs: number): string {
  const day = formatDay(epochMs, nowMs);
  const short = day === "Today" || day === "Yesterday" ? day : formatShortDate(epochMs);
  return `${short}, ${formatClock(epochMs)}`;
}

/** "Thu 27 Nov" */
export function formatShortDate(epochMs: number): string {
  return shortDateFormat.format(new Date(epochMs));
}

/** The local midnight starting the day `epochMs` falls on. */
export function localMidnight(epochMs: number): number {
  return addDays(epochMs, 0);
}

/**
 * The local midnight `days` days away from `epochMs`'s day. Built from calendar
 * fields: days are 23 or 25 hours long when the clocks change.
 */
export function addDays(epochMs: number, days: number): number {
  const date = new Date(epochMs);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

const HOUR_MS = 3_600_000;

/**
 * Every local-hour boundary of a day, both midnights included: 25 of them, or
 * 24 or 26 when the clocks change. Walked in real time, so the repeated hour of
 * an autumn day appears twice and the missing hour of a spring day not at all.
 */
export function hourBoundaries({ from, to }: TimeRange): number[] {
  const boundaries: number[] = [];
  let hour = from;
  while (hour < to) {
    boundaries.push(hour);
    // A half-hour clock change leaves one step at :30 (that day has no 02:00, for
    // example). The step after it snaps back to whole hours.
    const next = hour + HOUR_MS;
    const snapped = next - new Date(next).getMinutes() * 60_000;
    hour = snapped > hour && new Date(snapped).getMinutes() === 0 ? snapped : next;
  }
  boundaries.push(to);
  return boundaries;
}

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/** "Sat" */
export function formatWeekday(epochMs: number): string {
  return weekdayFormat.format(new Date(epochMs));
}

/** Monday first. */
export function weekdayNames(): string[] {
  // 1 January 2024 was a Monday.
  return Array.from({ length: 7 }, (_, i) => weekdayFormat.format(new Date(2024, 0, 1 + i)));
}

/** 0 for Monday to 6 for Sunday. */
export function weekdayIndex(epochMs: number): number {
  return (new Date(epochMs).getDay() + 6) % 7;
}
