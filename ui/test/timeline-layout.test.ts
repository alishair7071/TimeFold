import type { Session } from "@timefold/contracts";
import { describe, expect, it } from "vitest";
import {
  blockNear,
  indexAt,
  lastStartingAtOrBefore,
  layoutLanes,
  mergeBlocks,
  momentOfApp,
  percentOf,
} from "../src/timeline-layout";

const SEC = 1_000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

let nextId = 1;
function session(app: string | null, start: number, end: number, followsPrevious = true): Session {
  nextId += 1;
  return {
    id: nextId,
    app,
    excluded: false,
    title: "",
    start,
    end,
    durationMs: end - start,
    startedAt: start,
    endedAt: end,
    followsPrevious,
  };
}

const shape = (sessions: Session[]) =>
  mergeBlocks(sessions).map(({ app, start, end }) => [app.app, start, end]);

describe("mergeBlocks", () => {
  it("bridges under 30 s of another app", () => {
    expect(
      shape([
        session("a", 0, 5 * MIN),
        session("b", 5 * MIN, 5 * MIN + 29 * SEC),
        session("a", 5 * MIN + 29 * SEC, 9 * MIN),
      ]),
    ).toEqual([
      ["a", 0, 9 * MIN],
      ["b", 5 * MIN, 5 * MIN + 29 * SEC],
    ]);
  });

  it("does not bridge exactly 30 s", () => {
    expect(
      shape([
        session("a", 0, MIN),
        session("b", MIN, MIN + 30 * SEC),
        session("a", MIN + 30 * SEC, 2 * MIN),
      ]),
    ).toHaveLength(3);
  });

  it("adds up several apps in one gap", () => {
    const blocks = shape([
      session("a", 0, MIN),
      session("b", MIN, MIN + 20 * SEC),
      session("c", MIN + 20 * SEC, MIN + 40 * SEC),
      session("a", MIN + 40 * SEC, 2 * MIN),
    ]);
    expect(blocks.filter(([app]) => app === "a")).toHaveLength(2);
  });

  it("never bridges a pause, however short", () => {
    // 10 s with no session at all: idle, lock, sleep, or capture not running.
    expect(
      shape([session("a", 0, MIN), session("a", MIN + 10 * SEC, 2 * MIN, false)]),
    ).toHaveLength(2);
  });

  it("never bridges a gap that is part other app, part pause", () => {
    expect(
      shape([
        session("a", 0, MIN),
        session("b", MIN, MIN + 5 * SEC),
        session("a", MIN + 10 * SEC, 2 * MIN, false),
      ]),
    ).toHaveLength(3);
  });

  it("bridges the gap a visit too short to be a session leaves", () => {
    expect(shape([session("a", 0, MIN), session("a", MIN + 1_900, 2 * MIN)])).toEqual([
      ["a", 0, 2 * MIN],
    ]);
  });

  it("joins touching sessions of one app and counts them", () => {
    expect(mergeBlocks([session("a", 0, MIN), session("a", MIN, 2 * MIN)])).toEqual([
      { app: { app: "a", excluded: false }, start: 0, end: 2 * MIN, sessionCount: 2 },
    ]);
  });

  it("leaves its input alone", () => {
    const sessions = [session("a", 0, MIN), session("a", MIN, 2 * MIN)];
    const copy = structuredClone(sessions);
    mergeBlocks(sessions);
    expect(sessions).toEqual(copy);
  });
});

describe("layoutLanes", () => {
  it("ranks by the day's total and puts the rest in Other", () => {
    // Eight apps; app7 is used longest, app0 shortest.
    const sessions = Array.from({ length: 8 }, (_, i) =>
      session(`app${String(i)}`, i * HOUR, i * HOUR + (i + 1) * MIN),
    );
    const lanes = layoutLanes(sessions);
    expect(lanes.map((lane) => lane.app?.app)).toEqual([
      "app7",
      "app6",
      "app5",
      "app4",
      "app3",
      "app2",
      undefined,
    ]);
    expect(lanes.at(-1)?.blocks.map(({ app }) => app.app)).toEqual(["app0", "app1"]);
  });

  it("has no Other lane when everything fits, and a lane for unreadable processes", () => {
    const lanes = layoutLanes([session(null, 0, MIN)]);
    expect(lanes).toHaveLength(1);
    expect(lanes[0]?.app).toEqual({ app: null, excluded: false });
  });

  it("private apps have a lane of their own, apart from unreadable processes", () => {
    const hidden = { ...session(null, MIN, 3 * MIN), excluded: true };
    const lanes = layoutLanes([session(null, 0, MIN), hidden, session(null, 3 * MIN, 4 * MIN)]);
    // The unreadable one is bridged only by under 30 s, so it stays two blocks.
    expect(lanes.map((lane) => [lane.app?.excluded, lane.blocks.length])).toEqual([
      [true, 1],
      [false, 2],
    ]);
  });
});

describe("finding sessions", () => {
  const sessions = [session("a", 10, 20), session("b", 20, 30), session("c", 50, 60)];

  it.each([
    [9, -1],
    [10, 0],
    [19, 0],
    [20, 1],
    [30, -1],
    [49, -1],
    [59, 2],
    [60, -1],
  ])("indexAt(%i) is %i", (ts, index) => {
    expect(indexAt(sessions, ts)).toBe(index);
  });

  it("finds the session before a gap", () => {
    expect(lastStartingAtOrBefore(sessions, 40)).toBe(1);
    expect(lastStartingAtOrBefore([], 40)).toBe(-1);
  });
});

describe("momentOfApp", () => {
  const sessions = [session("a", 0, 10), session("b", 10, 20), session("a", 20, 40)];
  const a = { app: "a", excluded: false };

  it("keeps the moment when the app was in front, else takes the nearest one", () => {
    expect(momentOfApp(sessions, a, 5)).toBe(5);
    expect(momentOfApp(sessions, a, 12)).toBe(9);
    expect(momentOfApp(sessions, a, 18)).toBe(20);
    expect(momentOfApp(sessions, { app: "missing", excluded: false }, 18)).toBeNull();
    expect(momentOfApp(sessions, { app: null, excluded: true }, 18)).toBeNull();
  });
});

describe("blockNear", () => {
  const blocks = mergeBlocks([session("a", 10, 20), session("a", 100, 101, false)]);

  it("prefers the block under the click, then the closest within reach", () => {
    expect(blockNear(blocks, 15, 5)?.start).toBe(10);
    expect(blockNear(blocks, 97, 5)?.start).toBe(100);
    expect(blockNear(blocks, 60, 5)).toBeNull();
  });
});

describe("percentOf", () => {
  it("places moments within the whole day, midnight to midnight", () => {
    const day = { from: 0, to: 24 * HOUR };
    expect(percentOf(day, 0)).toBe(0);
    expect(percentOf(day, 12 * HOUR)).toBe(50);
    expect(percentOf(day, 24 * HOUR)).toBe(100);
  });
});
