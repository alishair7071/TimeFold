import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NewEvent } from "@timefold/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
  return { v: 1, type: "focus", ts, pid: 100, app, exe_path: `C:\\apps\\${app}`, title };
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
      before: { start: last.start, id: last.id },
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

describe("insertBatch", () => {
  it("writes all of a batch or none of it", () => {
    const broken = { ...focus(at(1), "Code.exe"), ts: "not a number" } as unknown as NewEvent;
    expect(() => {
      store.insertBatch([focus(at(0), "Code.exe"), broken]);
    }).toThrow();
    expect(store.listEvents({ limit: 10 })).toEqual([]);
  });
});
