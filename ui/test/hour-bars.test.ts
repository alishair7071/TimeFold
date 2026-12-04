import type { RollupInterval } from "@timefold/contracts";
import { describe, expect, it } from "vitest";
import { barsBetween, busiestStretch, hourBars, hoursSoFar, recentDays } from "../src/hour-bars";

const local = (year: number, month: number, day: number, hour = 0): number =>
  new Date(year, month - 1, day, hour).getTime();

const MIN = 60_000;
const interval = (from: number, to: number, activeMs: number): RollupInterval => ({
  from,
  to,
  activeMs,
  sessionCount: 1,
  apps: [],
  otherMs: 0,
});

describe("recentDays", () => {
  const now = local(2026, 12, 5, 14) + 23 * MIN;

  it("is a midnight for each day, oldest first, ending at now", () => {
    const boundaries = recentDays(now, 7);
    expect(boundaries).toHaveLength(8);
    expect(boundaries[0]).toBe(local(2026, 11, 29));
    expect(boundaries[6]).toBe(local(2026, 12, 5));
    // The last bar is today so far, so the days add up to the same time as the summary.
    expect(boundaries[7]).toBe(now);
    expect(boundaries.every((value, i) => i === 0 || value > (boundaries[i - 1] ?? 0))).toBe(true);
  });
});

describe("barsBetween", () => {
  const boundaries = recentDays(local(2026, 12, 5, 14), 7);

  it("gives one bar per interval and leaves the unanswered ones empty", () => {
    const bars = barsBetween(boundaries, [
      interval(local(2026, 11, 29), local(2026, 11, 30), 90 * MIN),
      interval(local(2026, 12, 5), local(2026, 12, 5, 14), 30 * MIN),
    ]);
    expect(bars).toHaveLength(7);
    expect(bars.map(({ activeMs }) => activeMs)).toEqual([90 * MIN, 0, 0, 0, 0, 0, 30 * MIN]);
    expect(bars[0]?.from).toBe(local(2026, 11, 29));
    expect(bars[6]?.to).toBe(local(2026, 12, 5, 14));
  });
});

describe("hours of a day", () => {
  const day = { from: local(2026, 12, 5), to: local(2026, 12, 6) };

  it("has a bar for every hour, including those still to come", () => {
    const bars = hourBars(day, [interval(local(2026, 12, 5, 9), local(2026, 12, 5, 10), 40 * MIN)]);
    expect(bars).toHaveLength(24);
    expect(bars[9]?.activeMs).toBe(40 * MIN);
    expect(bars[23]?.activeMs).toBe(0);
  });

  it("asks only up to now, so the hours add up to the summary", () => {
    const now = local(2026, 12, 5, 9) + 20 * MIN;
    expect(hoursSoFar(day, now).at(-1)).toBe(now);
    expect(hoursSoFar(day, now)).toHaveLength(11);
  });

  it("finds the busiest stretch, and none in an empty day", () => {
    const bars = hourBars(day, [
      interval(local(2026, 12, 5, 9), local(2026, 12, 5, 10), 40 * MIN),
      interval(local(2026, 12, 5, 10), local(2026, 12, 5, 11), 50 * MIN),
    ]);
    expect(busiestStretch(bars, 3)?.from).toBe(local(2026, 12, 5, 8));
    expect(busiestStretch(hourBars(day, []), 3)).toBeNull();
  });
});
