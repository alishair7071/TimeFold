/*
 * The Timeline's hour ruler.
 *
 * Which hours get a label depends on how wide the track actually is, not on a
 * fixed count: at 1200 px every second hour has room, in a narrow window only
 * every fourth, and labels that would touch are worse than no labels. Every
 * hour still gets a tick, so a label always points at a line you can see.
 */

import { formatClock } from "./local-time";

/** Hour steps worth offering. Each divides a day evenly, so the last tick lands on midnight. */
const STEPS = [1, 2, 3, 4, 6, 12];
/** Used when even half a day's labels would touch: there is nothing wider. */
const WIDEST_STEP = 12;

/** Room for "00:00" and clear air on both sides. */
export const MIN_LABEL_PX = 64;

/** The step used until the track has been measured; what the ruler used to do. */
const UNMEASURED_STEP = 2;

export interface HourTick {
  ts: number;
  /** Null for an hour that only gets a tick. */
  label: string | null;
}

/** The smallest whole-hour step whose labels stay MIN_LABEL_PX apart. */
export function labelStep(hourCount: number, widthPx: number): number {
  if (widthPx <= 0 || hourCount <= 0) return UNMEASURED_STEP;
  const perHour = widthPx / hourCount;
  return STEPS.find((step) => step * perHour >= MIN_LABEL_PX) ?? WIDEST_STEP;
}

/**
 * One tick per hour boundary, labelled on the step that fits.
 *
 * Labelled by the hour on the clock, never by position in the list: on the day
 * the clocks go back there are 26 boundaries, and counting them would label
 * 01:00, 03:00, 05:00 on one day and 00:00, 02:00, 04:00 on the next.
 */
export function hourTicks(hours: readonly number[], widthPx: number): HourTick[] {
  const step = labelStep(hours.length - 1, widthPx);
  const lastIndex = hours.length - 1;
  return hours.map((ts, index) => {
    const date = new Date(ts);
    const onTheHour = date.getMinutes() === 0 && date.getSeconds() === 0;
    if (!onTheHour || date.getHours() % step !== 0) return { ts, label: null };
    // The day ends at the next midnight. "00:00" there would read as the morning.
    const midnightEnd = index === lastIndex && date.getHours() === 0;
    return { ts, label: midnightEnd ? "24:00" : formatClock(ts) };
  });
}
