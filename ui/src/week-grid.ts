import type { RollupInterval } from "@timefold/contracts";
import { hourBars, type HourBar } from "./hour-bars";
import { addDays, hourBoundaries, weekdayIndex } from "./local-time";

export const DAYS_IN_WEEK = 7;

/** The local midnight starting the Monday of the week `epochMs` falls in. */
export function weekStart(epochMs: number): number {
  return addDays(epochMs, -weekdayIndex(epochMs));
}

/** The week's seven local midnights, Monday first. */
export function weekDays(start: number): number[] {
  return Array.from({ length: DAYS_IN_WEEK }, (_, day) => addDays(start, day));
}

/**
 * Every local hour of the week, both ends included: 169 boundaries in an
 * ordinary week, one fewer or more where the clocks change, and always under
 * the 200 a rollup request allows. Each midnight is shared by the days either
 * side of it, so it is sent once.
 */
export function weekBoundaries(days: readonly number[]): number[] {
  const boundaries: number[] = [];
  for (const day of days) {
    for (const hour of hoursOf(day)) {
      if (boundaries.at(-1) !== hour) boundaries.push(hour);
    }
  }
  return boundaries;
}

export interface WeekRow {
  /** Local midnight: the day this row is. */
  day: number;
  /** One per local hour of that day, in order. */
  hours: HourBar[];
  activeMs: number;
}

/** One row per day, with its hours. Days with nothing recorded are empty rows. */
export function weekRows(days: readonly number[], intervals: readonly RollupInterval[]): WeekRow[] {
  return days.map((day) => {
    const hours = hourBars({ from: day, to: addDays(day, 1) }, intervals);
    return { day, hours, activeMs: hours.reduce((sum, hour) => sum + hour.activeMs, 0) };
  });
}

/** The most active single hour of the week: what the shading is measured against. */
export function busiestHour(rows: readonly WeekRow[]): number {
  return Math.max(0, ...rows.flatMap(({ hours }) => hours.map(({ activeMs }) => activeMs)));
}

/** The day with the most active time, or null if the week is empty. */
export function busiestDay(rows: readonly WeekRow[]): WeekRow | null {
  const best = rows.reduce<WeekRow | null>(
    (most, row) => (most === null || row.activeMs > most.activeMs ? row : most),
    null,
  );
  return best === null || best.activeMs === 0 ? null : best;
}

function hoursOf(day: number): number[] {
  return hourBoundaries({ from: day, to: addDays(day, 1) });
}
