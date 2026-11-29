import type { RollupInterval } from "@timefold/contracts";
import { hourBoundaries, type TimeRange } from "./local-time";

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

/** One bar per local hour of the whole day. Hours still to come are empty bars. */
export function hourBars(day: TimeRange, intervals: readonly RollupInterval[]): HourBar[] {
  const hours = hourBoundaries(day);
  const byHour = new Map(intervals.map(({ from, activeMs }) => [from, activeMs]));
  return hours.slice(1).map((to, i) => {
    const from = hours[i] ?? to;
    return { from, to, activeMs: byHour.get(from) ?? 0 };
  });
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
