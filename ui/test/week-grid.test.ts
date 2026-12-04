import type { RollupInterval } from "@timefold/contracts";
import { describe, expect, it } from "vitest";
import { weekdayIndex } from "../src/local-time";
import {
  busiestDay,
  busiestHour,
  weekBoundaries,
  weekDays,
  weekRows,
  weekStart,
} from "../src/week-grid";

/** Local times, as the UI always works in: the grid is the viewer's week. */
const local = (year: number, month: number, day: number, hour = 0): number =>
  new Date(year, month - 1, day, hour).getTime();

const MIN = 60_000;
const interval = (from: number, activeMs: number): RollupInterval => ({
  from,
  to: from + 3_600_000,
  activeMs,
  sessionCount: 1,
  apps: [],
  otherMs: 0,
});

describe("weekStart", () => {
  it("is the Monday of that week, and Sunday belongs to the week before it", () => {
    // 30 November 2026 is a Monday; 6 December is the Sunday that ends its week.
    const monday = local(2026, 11, 30);
    expect(weekdayIndex(monday)).toBe(0);
    for (let day = 0; day < 7; day += 1) {
      expect(weekStart(local(2026, 11, 30) + day * 24 * 3_600_000 + 9 * 3_600_000)).toBe(monday);
    }
    expect(weekStart(local(2026, 12, 7))).toBe(local(2026, 12, 7));
  });
});

describe("weekDays and weekBoundaries", () => {
  const days = weekDays(local(2026, 11, 30));

  it("are seven local midnights, Monday first", () => {
    expect(days).toHaveLength(7);
    expect(days[0]).toBe(local(2026, 11, 30));
    expect(days[6]).toBe(local(2026, 12, 6));
  });

  it("send every hour once, ascending, and stay under the 200 a rollup allows", () => {
    const boundaries = weekBoundaries(days);
    // 7 days of 24 hours, plus the final midnight. No midnight appears twice.
    expect(boundaries).toHaveLength(169);
    expect(boundaries.length).toBeLessThanOrEqual(200);
    expect(boundaries[0]).toBe(days[0]);
    expect(boundaries.at(-1)).toBe(local(2026, 12, 7));
    expect(boundaries.every((value, i) => i === 0 || value > (boundaries[i - 1] ?? 0))).toBe(true);
    expect(new Set(boundaries).size).toBe(boundaries.length);
  });
});

describe("weekRows", () => {
  const days = weekDays(local(2026, 11, 30));
  const rows = weekRows(days, [
    interval(local(2026, 11, 30, 9), 40 * MIN),
    interval(local(2026, 12, 2, 14), 60 * MIN),
    interval(local(2026, 12, 2, 15), 20 * MIN),
  ]);

  it("puts every hour on its own day, and leaves empty days empty", () => {
    expect(rows).toHaveLength(7);
    expect(rows.every((row) => row.hours.length === 24)).toBe(true);
    expect(rows[0]?.hours[9]?.activeMs).toBe(40 * MIN);
    expect(rows[0]?.hours[10]?.activeMs).toBe(0);
    expect(rows[2]?.hours[14]?.activeMs).toBe(60 * MIN);
    expect(rows.map((row) => row.activeMs)).toEqual([40 * MIN, 0, 80 * MIN, 0, 0, 0, 0]);
  });

  it("knows the busiest hour and the busiest day", () => {
    expect(busiestHour(rows)).toBe(60 * MIN);
    expect(busiestDay(rows)?.day).toBe(local(2026, 12, 2));
  });

  it("has no busiest day in a week with nothing in it", () => {
    const empty = weekRows(days, []);
    expect(busiestHour(empty)).toBe(0);
    expect(busiestDay(empty)).toBeNull();
  });
});
