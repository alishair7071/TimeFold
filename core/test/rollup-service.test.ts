import type { IntervalTotals } from "@timefold/storage";
import { describe, expect, it } from "vitest";
import { RollupService } from "../src/rollup-service.js";

/** Gives every interval one app active for its whole length, and records each query. */
function recordingStore() {
  const queries: number[][] = [];
  return {
    queries,
    rollup(boundaries: readonly number[]): IntervalTotals[] {
      queries.push([...boundaries]);
      return boundaries.slice(1).map((to, i) => {
        const from = boundaries[i] ?? to;
        const apps = to > from ? [{ app: "Code.exe", excluded: false, activeMs: to - from }] : [];
        return { from, to, sessionCount: apps.length, apps };
      });
    },
  };
}

describe("RollupService cache", () => {
  it("queries past intervals once, and only the missing ones after that", () => {
    const store = recordingStore();
    const service = new RollupService(store);
    service.rollup([100, 200, 300], 100_000);
    service.rollup([0, 100, 200, 300, 400], 100_000);
    expect(store.queries).toEqual([
      [100, 200, 300],
      [0, 100],
      [300, 400],
    ]);
  });

  it("never caches an interval that isn't over, and never counts the future", () => {
    const store = recordingStore();
    const service = new RollupService(store);
    const hours = [0, 100_000, 200_000, 300_000];
    const first = service.rollup(hours, 150_000);
    expect(first.intervals.map((i) => i.activeMs)).toEqual([100_000, 50_000, 0]);
    const later = service.rollup(hours, 180_000);
    expect(later.intervals.map((i) => i.activeMs)).toEqual([100_000, 80_000, 0]);
    expect(store.queries[1]).toEqual([100_000, 180_000, 180_000]);
  });

  it("waits two seconds: a session begun just before the end may still come to count", () => {
    const store = recordingStore();
    const service = new RollupService(store);
    service.rollup([0, 100_000], 101_999);
    service.rollup([0, 100_000], 102_000);
    service.rollup([0, 100_000], 103_000);
    expect(store.queries).toHaveLength(2);
  });

  it("forgets intervals ending after a late event, and keeps earlier ones", () => {
    const store = recordingStore();
    const service = new RollupService(store);
    service.rollup([0, 100, 200, 300], 100_000);
    // A backdated idle_start at 150: the first interval can't be affected.
    service.invalidateFrom(150);
    service.rollup([0, 100, 200, 300], 100_000);
    expect(store.queries[1]).toEqual([100, 200, 300]);
  });
});

describe("RollupService top apps", () => {
  it("picks six apps over the whole request and adds the rest up as other", () => {
    const apps = [70, 60, 50, 40, 30, 20, 10].map((activeMs, i) => ({
      app: `app${String(i)}.exe`,
      excluded: false,
      activeMs,
    }));
    const service = new RollupService({
      rollup: ([from = 0, to = 0]) => [{ from, to, sessionCount: 7, apps }],
    });
    const { topApps, intervals } = service.rollup([0, 1_000], 100_000);
    expect(topApps).toEqual(
      [0, 1, 2, 3, 4, 5].map((i) => ({ app: `app${String(i)}.exe`, excluded: false })),
    );
    expect(intervals[0]).toMatchObject({ activeMs: 280, otherMs: 10, sessionCount: 7 });
    expect(intervals[0]?.apps).toHaveLength(6);
  });

  it("keeps private apps apart from apps Windows wouldn't name", () => {
    const apps = [
      { app: null, excluded: true, activeMs: 10 },
      { app: null, excluded: false, activeMs: 5 },
    ];
    const service = new RollupService({
      rollup: ([from = 0, to = 0]) => [{ from, to, sessionCount: 2, apps }],
    });
    expect(service.rollup([0, 1_000], 100_000).topApps).toEqual([
      { app: null, excluded: true },
      { app: null, excluded: false },
    ]);
  });
});
