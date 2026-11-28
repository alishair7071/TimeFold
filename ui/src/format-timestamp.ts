/*
 * Epoch ms (UTC) to the viewer's local time. This file is the only place local
 * time exists; everything else passes epoch milliseconds around.
 */

// 24-hour clock regardless of locale, as in the design: "14:22:08" stays one
// fixed-width column, where "2:22:08 pm" would wrap and misalign.
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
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
  return dayFormat.format(new Date(epochMs));
}
