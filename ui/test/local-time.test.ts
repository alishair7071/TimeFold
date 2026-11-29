import type { RollupInterval } from "@timefold/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { busiestStretch, hourBars, hoursSoFar } from "../src/hour-bars";
import { addDays, hourBoundaries, localMidnight } from "../src/local-time";
import { createSseParser, type SseMessage } from "../src/sse-parser";

const HOUR = 3_600_000;

// Removing TZ doesn't make Node forget it, so every test names its timezone.
beforeEach(() => {
  vi.stubEnv("TZ", "Asia/Karachi");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const boundariesOf = (year: number, month: number, day: number) => {
  const from = new Date(year, month - 1, day).getTime();
  return hourBoundaries({ from, to: addDays(from, 1) });
};

describe("hourBoundaries", () => {
  it("gives 25 boundaries on an ordinary day", () => {
    vi.stubEnv("TZ", "America/New_York");
    const hours = boundariesOf(2026, 11, 27);
    expect(hours).toHaveLength(25);
    expect(hours[0]).toBe(Date.UTC(2026, 10, 27, 5));
  });

  it("gives 24 when the clocks go forward and 26 when they go back", () => {
    vi.stubEnv("TZ", "America/New_York");
    expect(boundariesOf(2026, 3, 8)).toHaveLength(24);
    expect(boundariesOf(2026, 11, 1)).toHaveLength(26);
  });

  it("stays on whole local hours after a half-hour clock change", () => {
    vi.stubEnv("TZ", "Australia/Lord_Howe");
    const hours = boundariesOf(2026, 10, 4);
    // That day has no 02:00: 01:00 is followed by 02:30, then 03:00.
    const local = hours.map((hour) => [new Date(hour).getHours(), new Date(hour).getMinutes()]);
    expect(local.slice(0, 5)).toEqual([
      [0, 0],
      [1, 0],
      [2, 30],
      [3, 0],
      [4, 0],
    ]);
  });

  it("steps days by the calendar across a clock change", () => {
    vi.stubEnv("TZ", "America/New_York");
    const before = new Date(2026, 9, 31, 15).getTime();
    expect(addDays(before, 2)).toBe(new Date(2026, 10, 2).getTime());
    expect(localMidnight(before)).toBe(new Date(2026, 9, 31).getTime());
  });
});

describe("the day in Pakistan", () => {
  it("changes at local midnight, 19:00 UTC, and is 24 hours long", () => {
    const midnight = Date.UTC(2026, 10, 29, 19);
    expect(localMidnight(midnight - 1)).toBe(midnight - 24 * HOUR);
    expect(localMidnight(midnight)).toBe(midnight);
    expect(addDays(midnight, 1) - midnight).toBe(24 * HOUR);
  });
});

describe("hour bars", () => {
  // Midnight in Karachi (UTC+5).
  const from = Date.UTC(2026, 10, 26, 19);
  const day = { from, to: from + 24 * HOUR };
  const interval = (hour: number, activeMs: number): RollupInterval => ({
    from: from + hour * HOUR,
    to: from + (hour + 1) * HOUR,
    activeMs,
    sessionCount: 1,
    apps: [],
    otherMs: activeMs,
  });

  it("asks for every hour so far, ending at now", () => {
    const now = from + 2.5 * HOUR;
    expect(hoursSoFar(day, now)).toEqual([from, from + HOUR, from + 2 * HOUR, now]);
  });

  it("shows all 24 hours, losing nothing", () => {
    const bars = hourBars(day, [interval(0, 4), interval(9, 7), interval(23, 3)]);
    expect(bars).toHaveLength(24);
    expect(bars[0]).toEqual({ from, to: from + HOUR, activeMs: 4 });
    expect(bars.at(-1)?.to).toBe(day.to);
    expect(bars.reduce((sum, bar) => sum + bar.activeMs, 0)).toBe(14);
  });

  it("finds the busiest three hours", () => {
    const bars = hourBars(day, [interval(9, 5), interval(13, 9), interval(14, 9), interval(15, 9)]);
    expect(busiestStretch(bars, 3)).toEqual({ from: from + 13 * HOUR, to: from + 16 * HOUR });
    expect(busiestStretch(hourBars(day, []), 3)).toBeNull();
  });
});

describe("createSseParser", () => {
  it("handles messages split anywhere, and ignores comments", () => {
    const text = ': connected\n\nevent: changed\ndata: {"from":1,"to":2}\n\n: keep-alive\n\n';
    for (let cut = 0; cut <= text.length; cut += 1) {
      const messages: SseMessage[] = [];
      const parse = createSseParser((message) => messages.push(message));
      parse(text.slice(0, cut));
      parse(text.slice(cut));
      expect(messages).toEqual([{ event: "changed", data: '{"from":1,"to":2}' }]);
    }
  });
});
