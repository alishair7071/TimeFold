import type { RollupInterval } from "@timefold/contracts";
import { addDays, hourBoundaries, type TimeRange } from "./local-time";

export interface HourBar {
  from: number;
  to: number;
  activeMs: number;
}

/**
 * Boundaries for "today so far": every local hour up to now, then now itself.
 * Ending at `now` makes the bars add up to a summary of the same range.
 */
export function hoursSoFar(day: TimeRange, now: number): number[] {
  return [...hourBoundaries(day).filter((hour) => hour < now), now];
}

/**
 * One bar per interval between consecutive boundaries, in order. An interval
 * the rollup didn't answer for is an empty bar, not a missing one, so hours
 * still to come still take their place on the chart.
 */
export function barsBetween(
  boundaries: readonly number[],
  intervals: readonly RollupInterval[],
): HourBar[] {
  const byFrom = new Map(intervals.map(({ from, activeMs }) => [from, activeMs]));
  return boundaries.slice(1).map((to, i) => {
    const from = boundaries[i] ?? to;
    return { from, to, activeMs: byFrom.get(from) ?? 0 };
  });
}

/** One bar per local hour of the whole day. */
export function hourBars(day: TimeRange, intervals: readonly RollupInterval[]): HourBar[] {
  return barsBetween(hourBoundaries(day), intervals);
}

/**
 * Boundaries for the last `days` days: every local midnight, then `now`. The
 * last bar is today so far, so it means the same as the Active time card.
 */
export function recentDays(now: number, days: number): number[] {
  return [...Array.from({ length: days }, (_, i) => addDays(now, i - (days - 1))), now];
}

/** The run of `length` consecutive bars with the most active time; null if none has any. */
export function busiestStretch(bars: readonly HourBar[], length: number): TimeRange | null {
  let best: { total: number; range: TimeRange } | null = null;
  for (let i = 0; i + length <= bars.length; i += 1) {
    const run = bars.slice(i, i + length);
    const total = run.reduce((sum, { activeMs }) => sum + activeMs, 0);
    const first = run[0];
    const last = run.at(-1);
    if (first === undefined || last === undefined) continue;
    if (total > (best?.total ?? 0)) best = { total, range: { from: first.from, to: last.to } };
  }
  return best?.range ?? null;
}
