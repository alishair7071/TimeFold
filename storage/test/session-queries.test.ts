import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NewEvent } from "@timefold/contracts";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StoreBusyError } from "../src/event-store.js";
import { SqliteEventStore } from "../src/sqlite-event-store.js";

// Real SQLite file, real migrations, real queries. Every expected number below
// is worked out by hand from the duration rules in session-queries.ts.

const T0 = Date.UTC(2026, 10, 27, 9, 0, 0); // 09:00 UTC
const SEC = 1_000;
const MIN = 60 * SEC;
const at = (minutes: number, seconds = 0): number => T0 + minutes * MIN + seconds * SEC;

let dir: string;
let store: SqliteEventStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-sessions-"));
  store = new SqliteEventStore(join(dir, "timefold.db"));
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function focus(ts: number, app: string, title = app): NewEvent {
  const exe_path = `C:\\apps\\${app}`;
  return { v: 1, type: "focus", ts, pid: 100, app, exe_path, title, excluded: false };
}

function privateFocus(ts: number): NewEvent {
  const nothing = { pid: null, app: null, exe_path: null, title: null };
  return { v: 1, type: "focus", ts, ...nothing, excluded: true };
}

function mark(
  ts: number,
  type:
    | "idle_start"
    | "idle_end"
    | "session_lock"
    | "session_unlock"
    | "system_suspend"
    | "system_resume",
): NewEvent {
  return { v: 1, type, ts };
}

/*
 * One morning, minute by minute (from 09:00):
 *
 *   0:00  focus Code                      Code starts
 *  10:00  focus Chrome                    Code ends (10m). Chrome starts. A switch.
 *  11:00  title_change Chrome             nothing: same window
 *  12:00  idle_start                      Chrome ends (2m)
 *  13:00  focus explorer                  ignored: idle
 *  20:00  idle_end, focus Chrome          Chrome starts
 *  25:00  session_lock                    Chrome ends (5m)
 *  25:01  focus LockApp                   ignored: locked
 *  40:00  session_unlock, focus Chrome    Chrome starts
 *  45:00  capture_stopped                 Chrome ends (5m)
 *  45:01  capture_started, focus Chrome   Chrome starts
 *  50:00  system_suspend                  Chrome ends (4m59s)
 *  80:00  system_resume, focus Code       Code starts
 *  90:00  session_lock                    Code ends (10m)
 *  90:30  capture_stopped                 (capture crashed while locked)
 *  91:00  capture_started, focus Code     capture_started clears the lock: Code starts
 * 100:00  query `to`                      Code ends (9m)
 */
const morning: NewEvent[] = [
  focus(at(0), "Code.exe", "billing.ts — timefold"),
  focus(at(10), "chrome.exe", "Inbox"),
  {
    v: 1,
    type: "title_change",
    ts: at(11),
    pid: 100,
    app: "chrome.exe",
    exe_path: null,
    title: "Drive",
  },
  mark(at(12), "idle_start"),
  focus(at(13), "explorer.exe"),
  mark(at(20), "idle_end"),
  focus(at(20), "chrome.exe", "Inbox"),
  mark(at(25), "session_lock"),
  focus(at(25, 1), "LockApp.exe"),
  mark(at(40), "session_unlock"),
  focus(at(40), "chrome.exe", "Inbox"),
  { type: "capture_stopped", ts: at(45), pid: 100 },
  { type: "capture_started", ts: at(45, 1), pid: 101 },
  focus(at(45, 1), "chrome.exe", "Inbox"),
  mark(at(50), "system_suspend"),
  mark(at(80), "system_resume"),
  focus(at(80), "Code.exe", "capture-supervisor.ts — timefold"),
  mark(at(90), "session_lock"),
  { type: "capture_stopped", ts: at(90, 30), pid: 101 },
  { type: "capture_started", ts: at(91), pid: 102 },
  focus(at(91), "Code.exe", "capture-supervisor.ts — timefold"),
];

describe("summarize", () => {
  it("counts only present, captured time, per app", () => {
    store.insertBatch(morning);
    const summary = store.summarize({ from: at(0), to: at(100) });

    const code = 10 * MIN + 10 * MIN + 9 * MIN;
    const chrome = 2 * MIN + 5 * MIN + 5 * MIN + (4 * MIN + 59 * SEC);
    expect(summary.apps).toEqual([
      { app: "Code.exe", activeMs: code, sessionCount: 3 },
      { app: "chrome.exe", activeMs: chrome, sessionCount: 4 },
    ]);
    expect(summary.activeMs).toBe(code + chrome);
    expect(summary.appCount).toBe(2);
    // Only 10:00 Code → Chrome. Every other session follows a pause or a restart.
    expect(summary.switchCount).toBe(1);
    // Two 10-minute Code sessions tie; the later one wins.
    expect(summary.longestSession).toEqual({
      id: 17,
      app: "Code.exe",
      title: "capture-supervisor.ts — timefold",
      start: at(80),
      end: at(90),
      durationMs: 10 * MIN,
      startedAt: at(80),
      endedAt: at(90),
      followsPrevious: false,
    });
  });

  it("a session after lock → capture_stopped → capture_started counts", () => {
    store.insertBatch([
      focus(at(0), "Code.exe"),
      mark(at(1), "session_lock"),
      { type: "capture_stopped", ts: at(2), pid: 100 },
      { type: "capture_started", ts: at(3), pid: 101 },
      focus(at(3), "Code.exe"),
    ]);
    expect(store.summarize({ from: at(0), to: at(10) }).activeMs).toBe(1 * MIN + 7 * MIN);
  });

  it("clips sessions to the range, finding one that started before `from`", () => {
    store.insertBatch(morning);
    const summary = store.summarize({ from: at(5), to: at(30) });
    // Code 05:00–10:00, Chrome 10:00–12:00 and 20:00–25:00.
    expect(summary.apps).toEqual([
      { app: "chrome.exe", activeMs: 7 * MIN, sessionCount: 2 },
      { app: "Code.exe", activeMs: 5 * MIN, sessionCount: 1 },
    ]);
    expect(summary.switchCount).toBe(1);
  });

  it("knows a pause was already open at `from`", () => {
    store.insertBatch(morning);
    // 13:00 is inside the idle stretch: explorer's focus must not count.
    expect(store.summarize({ from: at(14), to: at(19) }).activeMs).toBe(0);
  });

  it("remembers a pause that opened days before the range", () => {
    const friday = at(0);
    const sunday = friday + 42 * 60 * MIN;
    const monday = friday + 63 * 60 * MIN;
    store.insertBatch([
      focus(friday - 60 * MIN, "Code.exe"),
      mark(friday, "idle_start"),
      focus(sunday, "updater.exe"), // a popup takes focus while nobody is there
      mark(monday, "idle_end"),
      focus(monday, "Code.exe"),
    ]);
    expect(store.summarize({ from: sunday - 12 * 60 * MIN, to: monday }).activeMs).toBe(0);
    // Also when the popup itself is the last focus before the range.
    expect(store.summarize({ from: sunday + MIN, to: monday }).activeMs).toBe(0);
  });

  it("finds a session that started more than a day before the range", () => {
    store.insertBatch([focus(at(0), "Code.exe")]);
    const from = at(0) + 30 * 60 * MIN;
    expect(store.summarize({ from, to: from + MIN }).activeMs).toBe(MIN);
  });

  it("is empty for a range with no events", () => {
    expect(store.summarize({ from: at(0), to: at(60) })).toEqual({
      from: at(0),
      to: at(60),
      activeMs: 0,
      appCount: 0,
      switchCount: 0,
      apps: [],
      longestSession: null,
    });
  });
});

describe("listSessions", () => {
  it("lists newest first and pages with a cursor", () => {
    store.insertBatch(morning);
    const range = { from: at(0), to: at(100) };

    const first = store.listSessions({ ...range, limit: 2 });
    expect(first.map((s) => [s.app, s.start, s.end])).toEqual([
      ["Code.exe", at(91), at(100)],
      ["Code.exe", at(80), at(90)],
    ]);

    const last = first.at(-1);
    if (last === undefined) throw new Error("expected a session");
    const second = store.listSessions({
      ...range,
      limit: 10,
      before: { startedAt: last.startedAt, id: last.id },
    });
    expect(second.map((s) => [s.app, s.start, s.durationMs])).toEqual([
      ["chrome.exe", at(45, 1), 4 * MIN + 59 * SEC],
      ["chrome.exe", at(40), 5 * MIN],
      ["chrome.exe", at(20), 5 * MIN],
      ["chrome.exe", at(10), 2 * MIN],
      ["Code.exe", at(0), 10 * MIN],
    ]);
  });
});

describe("runs", () => {
  it("ends a crashed run's session at its last sign of life", () => {
    const run = store.startRun(at(0));
    expect(run.recovered).toEqual([]);
    store.insertBatch([
      { type: "capture_started", ts: at(0), pid: 100 },
      focus(at(0, 5), "Code.exe"),
    ]);
    store.markRunAlive(run.runId, at(1));
    // Flushed after the last heartbeat, then the app is killed.
    store.insertBatch([
      {
        v: 1,
        type: "title_change",
        ts: at(2),
        pid: 100,
        app: "Code.exe",
        exe_path: null,
        title: "x",
      },
    ]);

    // Ten hours later, the next run starts.
    const next = store.startRun(at(600));
    expect(next.recovered).toEqual([{ runId: run.runId, stoppedAt: at(2) }]);
    expect(store.summarize({ from: at(0), to: at(601) }).activeMs).toBe(2 * MIN - 5 * SEC);
  });

  it("leaves cleanly finished runs alone", () => {
    const run = store.startRun(at(0));
    store.finishRun(run.runId, at(5));
    expect(store.startRun(at(10)).recovered).toEqual([]);
  });
});

describe("latestExePath", () => {
  it("is where the app was last seen, skipping events without a path", () => {
    store.insertBatch([
      { ...focus(at(0), "a.exe"), exe_path: "C:\\old\\a.exe" } as NewEvent,
      { ...focus(at(1), "a.exe"), exe_path: "C:\\new\\a.exe" } as NewEvent,
      { ...focus(at(2), "a.exe"), exe_path: null } as NewEvent,
    ]);
    expect(store.latestExePath("a.exe")).toBe("C:\\new\\a.exe");
    expect(store.latestExePath("unknown.exe")).toBeNull();
  });
});

describe("insertBatch", () => {
  it("writes all of a batch or none of it", () => {
    const broken = { ...focus(at(1), "Code.exe"), ts: "not a number" } as unknown as NewEvent;
    expect(() => {
      store.insertBatch([focus(at(0), "Code.exe"), broken]);
    }).toThrow();
    expect(store.listEvents({ limit: 10 })).toEqual([]);
  });
});

describe("session times and filters", () => {
  // T0 is 09:00, so this is the 10:00 boundary.
  const hour = at(60);

  it("splits a session crossing a boundary, and keeps its real times on both sides", () => {
    store.insertBatch([focus(hour - 10 * MIN, "Code.exe"), mark(hour + 10 * MIN, "session_lock")]);
    const before = store.listSessions({ from: at(0), to: hour, limit: 10 });
    const after = store.listSessions({ from: hour, to: at(120), limit: 10 });
    const real = { startedAt: hour - 10 * MIN, endedAt: hour + 10 * MIN, durationMs: 10 * MIN };
    expect(before).toMatchObject([{ start: hour - 10 * MIN, end: hour, ...real }]);
    expect(after).toMatchObject([{ start: hour, end: hour + 10 * MIN, ...real }]);
  });

  it("an unfinished session has no endedAt", () => {
    store.insertBatch([focus(at(0), "Code.exe")]);
    expect(store.listSessions({ from: at(0), to: at(5), limit: 1 })).toMatchObject([
      { end: at(5), endedAt: null },
    ]);
  });

  it("filters by app without stretching sessions over other apps", () => {
    store.insertBatch([
      focus(at(0), "Code.exe"),
      focus(at(1), "chrome.exe"),
      focus(at(5), "Code.exe"),
      mark(at(6), "session_lock"),
    ]);
    const code = store.listSessions({ from: at(0), to: at(10), limit: 10, app: "Code.exe" });
    expect(code.map((s) => [s.start, s.durationMs])).toEqual([
      [at(5), MIN],
      [at(0), MIN],
    ]);
  });

  it("steps forwards with `after`, oldest first", () => {
    store.insertBatch(morning);
    const range = { from: at(0), to: at(100) };
    const first = store.listSessions({ ...range, limit: 2, after: { startedAt: at(0), id: 0 } });
    expect(first.map((s) => s.start)).toEqual([at(0), at(10)]);
    const last = first[1];
    if (last === undefined) throw new Error("expected a session");
    const next = store.listSessions({ ...range, limit: 1, after: last });
    expect(next.map((s) => s.start)).toEqual([at(20)]);
  });
});

describe("the two-second minimum", () => {
  const ms = (value: number): number => T0 + value;

  it.each([
    [1_900, 0],
    [1_999, 0],
    [2_000, 1],
  ])("a visit of %i ms gives %i sessions", (length, count) => {
    store.insertBatch([
      focus(ms(0), "Code.exe"),
      focus(ms(60_000), "chrome.exe"),
      focus(ms(60_000 + length), "slack.exe"),
      mark(ms(120_000), "session_lock"),
    ]);
    const range = { from: ms(0), to: ms(120_000) };
    const chrome = store.listSessions({ ...range, limit: 10, app: "chrome.exe" });
    expect(chrome).toHaveLength(count);
    // Summary, sessions and rollups agree, and the short visit's time is nobody's.
    const expected = 120_000 - (count === 0 ? length : 0);
    expect(store.summarize(range).activeMs).toBe(expected);
    const rollup = store.rollup([ms(0), ms(90_000), ms(120_000)]);
    expect(rollup.flatMap((i) => i.apps).reduce((sum, a) => sum + a.activeMs, 0)).toBe(expected);
    expect(store.summarize(range).switchCount).toBe(1 + count);
  });

  it("coming back to the same window after a short visit is not a switch", () => {
    store.insertBatch([
      focus(ms(0), "Code.exe"),
      focus(ms(60_000), "chrome.exe"),
      focus(ms(61_000), "Code.exe"),
      focus(ms(90_000), "slack.exe"),
      mark(ms(120_000), "session_lock"),
    ]);
    const range = { from: ms(0), to: ms(120_000) };
    expect(store.summarize(range).switchCount).toBe(1);
    const sessions = store.listSessions({ ...range, limit: 10, after: { startedAt: 0, id: 0 } });
    expect(sessions.map((s) => s.followsPrevious)).toEqual([false, true, true]);
  });

  it("a pause between sessions breaks followsPrevious, a short visit doesn't hide it", () => {
    store.insertBatch([
      focus(ms(0), "Code.exe"),
      focus(ms(30_000), "chrome.exe"),
      mark(ms(30_500), "session_lock"),
      mark(ms(31_000), "session_unlock"),
      focus(ms(31_000), "Code.exe"),
    ]);
    const sessions = store.listSessions({ from: ms(0), to: ms(60_000), limit: 10 });
    expect(sessions.map((s) => s.followsPrevious)).toEqual([false, false]);
    expect(store.summarize({ from: ms(0), to: ms(60_000) }).switchCount).toBe(0);
  });

  it("judges the real length: both sides of a boundary keep their part", () => {
    store.insertBatch([focus(ms(59_000), "Code.exe"), mark(ms(61_500), "session_lock")]);
    const rollup = store.rollup([ms(0), ms(60_000), ms(120_000)]);
    expect(rollup.map((i) => i.apps[0]?.activeMs)).toEqual([1_000, 1_500]);
  });

  it("an open session counts once it has lasted two seconds as of now", () => {
    store.insertBatch([focus(ms(0), "Code.exe")]);
    const range = { from: ms(0), to: ms(1_000) };
    expect(store.listSessions({ ...range, limit: 1, asOf: ms(1_500) })).toEqual([]);
    expect(store.listSessions({ ...range, limit: 1, asOf: ms(2_000) })).toHaveLength(1);
  });

  it("a page read without input for 150 s stays a full-length session", () => {
    // The idle threshold is 180 s, so 150 s without input raises no idle_start
    // at all (capture's test_idle_monitor.py covers that half).
    store.insertBatch([focus(ms(0), "chrome.exe"), focus(ms(150_000), "Code.exe")]);
    expect(
      store.listSessions({ from: ms(0), to: ms(160_000), limit: 5, app: "chrome.exe" }),
    ).toMatchObject([{ durationMs: 150_000 }]);
  });

  it("walking away for 5 minutes is still removed in full", () => {
    // idle_start is backdated to the last input, 20 s into the session.
    store.insertBatch([
      focus(ms(0), "chrome.exe"),
      mark(ms(20_000), "idle_start"),
      mark(ms(320_000), "idle_end"),
      focus(ms(320_000), "chrome.exe"),
      mark(ms(330_000), "session_lock"),
    ]);
    expect(store.summarize({ from: ms(0), to: ms(330_000) }).activeMs).toBe(30_000);
  });
});

describe("pauses you asked for", () => {
  it("end the session, and only capture_resumed ends them", () => {
    store.insertBatch([
      focus(at(0), "Code.exe"),
      { type: "capture_paused", ts: at(10) },
      // TimeFold is restarted during the pause: capture_started must not end it.
      { type: "capture_stopped", ts: at(12), pid: 100 },
      { type: "capture_started", ts: at(13), pid: 101 },
      focus(at(13), "Code.exe"),
      { type: "capture_resumed", ts: at(25) },
      focus(at(25), "chrome.exe"),
    ]);
    const sessions = store.listSessions({ from: at(0), to: at(30), limit: 10 });
    expect(sessions.map((s) => [s.app, s.start, s.end, s.followsPrevious])).toEqual([
      ["chrome.exe", at(25), at(30), false],
      ["Code.exe", at(0), at(10), false],
    ]);
    // Also for a range that begins inside the pause.
    expect(store.summarize({ from: at(15), to: at(20) }).activeMs).toBe(0);
  });

  it("capture_resumed ends an idle stretch capture never reported the end of", () => {
    store.insertBatch([
      focus(at(0), "Code.exe"),
      mark(at(1), "idle_start"),
      { type: "capture_paused", ts: at(2) },
      // You came back during the pause: capture sent nothing.
      { type: "capture_resumed", ts: at(10) },
      focus(at(10), "Code.exe"),
    ]);
    expect(store.summarize({ from: at(0), to: at(12) }).activeMs).toBe(3 * MIN);
  });

  it("an idle stretch restated after the resume still counts as idle", () => {
    store.insertBatch([
      focus(at(0), "Code.exe"),
      { type: "capture_paused", ts: at(2) },
      { type: "capture_resumed", ts: at(10) },
      mark(at(10), "idle_start"),
      focus(at(10), "Code.exe"),
    ]);
    expect(store.summarize({ from: at(0), to: at(12) }).activeMs).toBe(2 * MIN);
  });
});

describe("private apps", () => {
  it("take no time at all, unlike apps Windows wouldn't name", () => {
    store.insertBatch([
      focus(at(0), "Code.exe"),
      privateFocus(at(10)),
      { ...focus(at(20), "x"), app: null, exe_path: null } as NewEvent,
      focus(at(25), "Code.exe"),
    ]);
    const range = { from: at(0), to: at(30) };
    // The ten minutes in the private app belong to nobody: not to it, and not
    // to the app before it, whose session the private focus still ends.
    expect(store.summarize(range).apps).toEqual([
      { app: "Code.exe", activeMs: 15 * MIN, sessionCount: 2 },
      { app: null, activeMs: 5 * MIN, sessionCount: 1 },
    ]);
    expect(store.summarize(range).activeMs).toBe(20 * MIN);
    expect(store.rollup([range.from, range.to])[0]?.apps).toHaveLength(2);
    expect(store.listSessions({ ...range, limit: 10 }).map((s) => s.start)).toEqual([
      at(25),
      at(20),
      at(0),
    ]);
    const unknown = store.listSessions({ ...range, limit: 10, app: null });
    expect(unknown.map((s) => s.start)).toEqual([at(20)]);
    // The row is still there: nameless, so the session before it ends.

    expect(store.listEvents({ limit: 3 })[2]).toEqual({
      ...{ id: 2, type: "focus", ts: at(10), pid: null, app: null },
      ...{ exe_path: null, title: null, excluded: true },
    });
  });
});

describe("a busy database", () => {
  it("is reported at once, without waiting", () => {
    const other = new Database(join(dir, "timefold.db"));
    other.exec("BEGIN IMMEDIATE");
    const started = performance.now();
    expect(() => store.insertBatch([focus(at(0), "Code.exe")])).toThrow(StoreBusyError);
    expect(performance.now() - started).toBeLessThan(100);
    other.exec("COMMIT");
    other.close();
    store.insertBatch([focus(at(0), "Code.exe")]);
    expect(store.hasActivity()).toBe(true);
  });
});

describe("settings and pause", () => {
  it("saves only on top of the revision it was told", () => {
    expect(store.settings()).toBeNull();
    expect(store.saveSettings("a", 0)).toBe(1);
    expect(store.saveSettings("b", 0)).toBeNull();
    expect(store.saveSettings("b", 1)).toBe(2);
    expect(store.settings()).toEqual({ document: "b", revision: 2 });
  });

  it("remembers a pause, with or without an end", () => {
    expect(store.pause()).toBeNull();
    store.setPause({ since: 5, until: null });
    expect(store.pause()).toEqual({ since: 5, until: null });
    store.setPause({ since: 5, until: 9 });
    expect(store.pause()).toEqual({ since: 5, until: 9 });
    store.setPause(null);
    expect(store.pause()).toBeNull();
  });
});

describe("rollup", () => {
  it("adds up to the summary for the same range", () => {
    store.insertBatch(morning);
    const boundaries = [at(0), at(7), at(22), at(45), at(80), at(100)];
    const intervals = store.rollup(boundaries);
    const summary = store.summarize({ from: at(0), to: at(100) });
    const total = intervals.flatMap((i) => i.apps).reduce((sum, a) => sum + a.activeMs, 0);
    expect(total).toBe(summary.activeMs);
  });

  it("splits a session crossing an hour boundary by exact overlap", () => {
    store.insertBatch([focus(at(50), "Code.exe"), mark(at(75), "session_lock")]);
    expect(store.rollup([at(0), at(60), at(120)])).toEqual([
      {
        from: at(0),
        to: at(60),
        sessionCount: 1,
        apps: [{ app: "Code.exe", activeMs: 10 * MIN }],
      },
      {
        from: at(60),
        to: at(120),
        sessionCount: 1,
        apps: [{ app: "Code.exe", activeMs: 15 * MIN }],
      },
    ]);
  });

  it("splits a session crossing midnight between the two days", () => {
    const midnight = Date.UTC(2026, 10, 28);
    const day = 24 * 60 * MIN;
    store.insertBatch([
      focus(midnight - 40 * MIN, "Code.exe"),
      mark(midnight + 25 * MIN, "idle_start"),
    ]);
    const days = store.rollup([midnight - day, midnight, midnight + day]);
    expect(days.map((d) => d.apps)).toEqual([
      [{ app: "Code.exe", activeMs: 40 * MIN }],
      [{ app: "Code.exe", activeMs: 25 * MIN }],
    ]);
  });

  it("returns an entry for every interval, also empty ones", () => {
    expect(store.rollup([at(0), at(60)])).toEqual([
      { from: at(0), to: at(60), sessionCount: 0, apps: [] },
    ]);
  });
});

/*
 * A second, deliberately naive implementation, replaying every event from the
 * beginning. Too slow to ship, but obviously right, so random logs can check
 * the SQL against it, including odd sequences such as an unlock with no lock.
 */
function replay(events: readonly NewEvent[], from: number, to: number) {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const paused = { idle: false, lock: false, sleep: false, user: false, gap: false };
  const found: [app: string | null, start: number, end: number][] = [];
  let open: { app: string | null; ts: number } | null = null;
  const close = (ts: number): void => {
    if (open !== null) {
      const start = Math.max(open.ts, from);
      const end = Math.min(ts, to);
      // Still open: its length as of `to`, like the query's default.
      const real = (ts === Number.MAX_SAFE_INTEGER ? to : ts) - open.ts;
      if (end > start && real >= 2_000) found.push([open.app, start, end]);
    }
    open = null;
  };
  for (const event of sorted) {
    switch (event.type) {
      case "focus":
        close(event.ts);
        if (!Object.values(paused).includes(true)) open = { app: event.app, ts: event.ts };
        break;
      case "capture_paused":
        close(event.ts);
        paused.user = true;
        break;
      case "capture_resumed":
        paused.user = paused.idle = paused.lock = paused.sleep = false;
        break;
      case "history_gap_start":
        close(event.ts);
        paused.gap = true;
        break;
      case "history_gap_end":
        paused.gap = false;
        break;
      case "idle_start":
        close(event.ts);
        paused.idle = true;
        break;
      case "session_lock":
        close(event.ts);
        paused.lock = true;
        break;
      case "system_suspend":
        close(event.ts);
        paused.sleep = true;
        break;
      case "idle_end":
        paused.idle = false;
        break;
      case "session_unlock":
        paused.lock = false;
        break;
      case "system_resume":
        paused.sleep = false;
        break;
      case "capture_started":
        close(event.ts);
        paused.idle = paused.lock = paused.sleep = false;
        break;
      case "capture_stopped":
        close(event.ts);
        break;
      case "title_change":
        break;
    }
  }
  close(Number.MAX_SAFE_INTEGER);
  return found;
}

describe("against a naive replay of random logs", () => {
  it("gives the same sessions for any range, however long the pauses", () => {
    let seed = 20_261_129;
    const random = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const pick = <T>(items: readonly [T, ...T[]]): T =>
      items[Math.floor(random() * items.length)] ?? items[0];

    for (let log = 0; log < 12; log += 1) {
      const path = join(dir, `random-${String(log)}.db`);
      const randomStore = new SqliteEventStore(path);
      const events: NewEvent[] = [];
      let ts = T0;
      for (let i = 0; i < 120; i += 1) {
        // Mostly minutes apart, sometimes days: the case a fixed lookback misses.
        ts += 1 + Math.floor(random() * (random() < 0.1 ? 3 * 24 * 60 * MIN : 10 * MIN));
        const kind = pick(["focus", "focus", "focus", "focus", "mark", "mark", "run", "own"]);
        if (kind === "focus") events.push(focus(ts, pick(["a.exe", "b.exe", "c.exe"])));
        else if (kind === "run")
          events.push({ type: pick(["capture_started", "capture_stopped"]), ts, pid: 7 });
        else if (kind === "own")
          events.push({
            type: pick([
              "capture_paused",
              "capture_resumed",
              "capture_resumed",
              "history_gap_start",
              "history_gap_end",
            ]),
            ts,
          });
        else
          events.push(
            mark(
              ts,
              pick([
                "idle_start",
                "idle_end",
                "session_lock",
                "session_unlock",
                "system_suspend",
                "system_resume",
              ]),
            ),
          );
      }
      // Inserted out of order, as backdated events are.
      randomStore.insertBatch([...events].reverse());
      for (let q = 0; q < 25; q += 1) {
        const from = T0 + Math.floor(random() * (ts - T0));
        const to = from + 1 + Math.floor(random() * 2 * 24 * 60 * MIN);
        const actual = randomStore
          .listSessions({ from, to, limit: 1_000, after: { startedAt: 0, id: 0 } })
          .map((s) => [s.app, s.start, s.end]);
        expect(actual).toEqual(replay(events, from, to));
      }
      randomStore.close();
    }
  });
});
