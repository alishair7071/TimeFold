import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NewEvent } from "@timefold/contracts";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HistoryMaintenance } from "../src/history-maintenance.js";
import { SqliteEventStore } from "../src/sqlite-event-store.js";

const DAY = 24 * 60 * 60 * 1_000;
const MIN = 60 * 1_000;
const NOW = Date.UTC(2026, 10, 30, 12);
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

let dir: string;
let path: string;
let store: SqliteEventStore;
let maintenance: HistoryMaintenance;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-maintenance-"));
  path = join(dir, "timefold.db");
  store = new SqliteEventStore(path);
  maintenance = new HistoryMaintenance(path);
});

afterEach(() => {
  maintenance.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function focus(ts: number, app: string, title = app): NewEvent {
  return { v: 1, type: "focus", ts, pid: 1, app, exe_path: `C:\\${app}`, title, excluded: false };
}
function titleChange(ts: number, app: string, title: string): NewEvent {
  return { v: 1, type: "title_change", ts, pid: 1, app, exe_path: null, title };
}
function text(ts: number, app: string, body: string): NewEvent {
  return {
    ...{ v: 1, type: "text_snapshot", ts, pid: 1, app, exe_path: null, title: app },
    ...{ text: body, text_hash: "a".repeat(64), char_count: body.length, truncated: false },
  };
}
const sessions = (from: number, to: number): [string | null, number, number][] =>
  store
    .listSessions({ from, to, limit: 1_000, after: { startedAt: 0, id: 0 } })
    .map((s) => [s.app, s.start, s.end]);
const found = (word: string): number =>
  store.search({ match: `"${word}"`, from: 0, to: NOW + DAY, limit: 50, offset: 0 }).hits.length;

function query(sql: string): Record<string, unknown>[] {
  const db = new Database(path);
  try {
    return db.prepare<[], Record<string, unknown>>(sql).all();
  } finally {
    db.close();
  }
}
function execute(sql: string): void {
  const db = new Database(path);
  db.exec(sql);
  db.close();
}
function pin(from: number, to: number): void {
  execute(
    `INSERT INTO pins (from_ts, to_ts, label, created_at) VALUES (${String(from)}, ${String(to)}, '', 0)`,
  );
}
/** Throws if the search index and what it indexes disagree. */
function checkIndex(): void {
  execute("INSERT INTO search_index (search_index, rank) VALUES ('integrity-check', 1)");
}

/** Text that doesn't compress into the same few index entries. */
function words(seed: number, length: number): string {
  let state = seed;
  let out = "";
  while (out.length < length) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    out += `${state.toString(36)} `;
  }
  return out.slice(0, length);
}

// Building and merging real indexes takes seconds.
describe("prune", { timeout: 60_000 }, () => {
  it("deletes old text, keeps recent and pinned text, and shrinks the file", () => {
    for (let day = 10; day >= 0; day -= 1) {
      const at = NOW - day * DAY;
      const batch: NewEvent[] = [focus(at, "Code.exe", `day${String(day)}`)];
      for (let i = 0; i < 60; i += 1) {
        const marker = i === 0 ? `zebra${String(day)} ` : "";
        batch.push(text(at + 5_000 + i * 1_000, "Code.exe", marker + words(day * 100 + i, 3_000)));
      }
      batch.push({ v: 1, type: "session_lock", ts: at + 10 * MIN });
      batch.push({ v: 1, type: "session_unlock", ts: at + 11 * MIN });
      store.insertBatch(batch);
    }
    pin(NOW - 8 * DAY, NOW - 8 * DAY + 10 * MIN);
    const before = sessions(0, NOW + MIN);
    query("PRAGMA wal_checkpoint(TRUNCATE)");
    const sizeBefore = statSync(path).size;

    const result = maintenance.prune({
      textBefore: NOW - DAY,
      activityBefore: NOW - 30 * DAY,
      limitBytes: NO_LIMIT,
    });

    expect(result).toEqual({ texts: 8 * 60, events: 0 });
    expect(found("zebra9")).toBe(0);
    expect(found("zebra8")).toBe(1);
    expect(found("zebra1")).toBe(1);
    expect(found("zebra0")).toBe(1);
    expect(sessions(0, NOW + MIN)).toEqual(before);
    expect(statSync(path).size).toBeLessThan(sizeBefore * 0.5);
    // Not merely unreachable: the words are gone from the file.
    expect(readFileSync(path).includes("zebra9")).toBe(false);
    expect(readFileSync(path).includes("zebra8")).toBe(true);
    checkIndex();
  });

  it("deletes old activity without changing any session that is left", () => {
    const batch: NewEvent[] = [];
    for (let day = 10; day >= 0; day -= 1) {
      const at = NOW - day * DAY;
      batch.push({ type: "capture_started", ts: at - 1, pid: 1 });
      for (let i = 0; i < 30; i += 1) batch.push(focus(at + i * MIN, `app${String(i % 3)}.exe`));
      batch.push(titleChange(at + 2 * MIN, "app2.exe", "other"));
      batch.push({ v: 1, type: "session_lock", ts: at + 31 * MIN });
      batch.push(focus(at + 31 * MIN + 500, "LockApp.exe"));
    }
    store.insertBatch(batch);
    // In the middle of a session; and one whole session of an old day is pinned.
    const cutoff = NOW - 5 * DAY + 10 * MIN + 30_000;
    const pinned = NOW - 8 * DAY + 4 * MIN;
    pin(pinned, pinned + MIN);
    const everything = sessions(0, NOW + DAY);

    for (let run = 0; run < 2; run += 1) {
      maintenance.prune({ textBefore: 0, activityBefore: cutoff, limitBytes: NO_LIMIT });
      const left = sessions(0, NOW + DAY);
      const expected = everything.filter(
        ([, start, end]) => end > cutoff || (start >= pinned && start < pinned + MIN),
      );
      expect(left).toEqual(expected);
      // Nothing between the pin and the cutoff turned into time.
      expect(store.summarize({ from: pinned + MIN, to: pinned + 2 * DAY }).activeMs).toBe(0);
    }
    expect(query("SELECT COUNT(*) AS n FROM events WHERE type LIKE 'history_gap%'")[0]?.["n"]).toBe(
      2,
    );
    checkIndex();
  });

  it("keeps the pause state at the cutoff: a lock screen never becomes activity", () => {
    store.insertBatch([
      focus(NOW - 3 * DAY, "Code.exe"),
      { v: 1, type: "session_lock", ts: NOW - 2 * DAY },
      focus(NOW - DAY + 500, "LockApp.exe"),
      { v: 1, type: "session_unlock", ts: NOW },
      focus(NOW, "Code.exe"),
    ]);
    maintenance.prune({ textBefore: 0, activityBefore: NOW - DAY, limitBytes: NO_LIMIT });
    expect(sessions(0, NOW + MIN)).toEqual([["Code.exe", NOW, NOW + MIN]]);
  });

  it("over the limit: oldest text first, then oldest activity, never anything pinned", () => {
    const old = NOW - 9 * DAY;
    for (let day = 9; day >= 0; day -= 1) {
      const at = NOW - day * DAY;
      const batch: NewEvent[] = [focus(at, "Code.exe", `day${String(day)}`)];
      for (let i = 0; i < 40; i += 1)
        batch.push(text(at + 5_000 + i * 1_000, "Code.exe", words(day * 100 + i, 4_000)));
      batch.push({ v: 1, type: "session_lock", ts: at + 10 * MIN });
      batch.push({ v: 1, type: "session_unlock", ts: at + 11 * MIN });
      store.insertBatch(batch);
    }
    pin(old, old + 10 * MIN);
    const limitBytes = Math.round(store.databaseBytes() / 2);
    maintenance.prune({ textBefore: 0, activityBefore: 0, limitBytes });
    expect(store.databaseBytes()).toBeLessThanOrEqual(limitBytes * 0.9 + 20_000);
    expect(query("SELECT COUNT(*) AS n FROM events WHERE type = 'focus'")[0]?.["n"]).toBe(10);
    const textDays = query(
      "SELECT DISTINCT e.title FROM text_snapshots AS t JOIN events AS e ON e.id = t.focus_event_id ORDER BY e.ts",
    ).map(({ title }) => title);
    expect(textDays[0]).toBe("day9"); // pinned
    expect(textDays.at(-1)).toBe("day0");
    expect(textDays).not.toContain("day8");

    // A limit nothing can meet: everything goes but the pin, and it stops.
    maintenance.prune({ textBefore: 0, activityBefore: 0, limitBytes: 1 });
    expect(sessions(0, NOW + MIN)).toEqual([["Code.exe", old, old + 10 * MIN]]);
    checkIndex();
  });
});

describe("deleteRange", () => {
  it("empties the hour, and the session before doesn't stretch over it", () => {
    const cutoff = NOW - 60 * MIN;
    store.insertBatch([
      focus(cutoff - 20 * MIN, "Code.exe"),
      focus(cutoff + 10 * MIN, "chrome.exe", "secret title"),
      text(cutoff + 11 * MIN, "chrome.exe", "secret words here"),
      titleChange(cutoff + 12 * MIN, "chrome.exe", "secret again"),
    ]);
    let hiddenAt: [string | null, number, number][] = [];
    maintenance.deleteRange({ from: cutoff, to: NOW }, () => {
      hiddenAt = sessions(0, NOW);
    });
    // Capture is asked to say which window is in front.
    store.insertBatch([focus(NOW, "chrome.exe")]);

    const left = [["Code.exe", cutoff - 20 * MIN, cutoff]];
    expect(hiddenAt).toEqual(left);
    expect(sessions(0, NOW + MIN)).toEqual([...left, ["chrome.exe", NOW, NOW + MIN]]);
    expect(found("secret")).toBe(0);
    query("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(path).includes("secret")).toBe(false);
    checkIndex();
  });

  it("removes one session from the middle without touching its neighbours", () => {
    store.insertBatch([
      focus(NOW, "a.exe"),
      focus(NOW + MIN, "b.exe"),
      focus(NOW + 2 * MIN, "c.exe"),
      focus(NOW + 3 * MIN, "d.exe"),
    ]);
    maintenance.deleteRange({ from: NOW + MIN, to: NOW + 2 * MIN }, () => undefined);
    expect(sessions(0, NOW + 3 * MIN)).toEqual([
      ["a.exe", NOW, NOW + MIN],
      ["c.exe", NOW + 2 * MIN, NOW + 3 * MIN],
    ]);
  });

  it("deletes what is asked although it is pinned", () => {
    store.insertBatch([focus(NOW, "a.exe"), focus(NOW + MIN, "b.exe")]);
    pin(NOW, NOW + MIN);
    maintenance.deleteRange({ from: NOW, to: NOW + MIN }, () => undefined);
    expect(sessions(0, NOW + 2 * MIN)).toEqual([["b.exe", NOW + MIN, NOW + 2 * MIN]]);
  });

  it("deletes everything asked for before it lets itself be stopped", () => {
    store.insertBatch(
      Array.from({ length: 3_000 }, (_, i) => focus(NOW + i, "a.exe", `secret${String(i)}`)),
    );
    const stopping = new HistoryMaintenance(path, (mayStop) => {
      if (mayStop) throw new Error("stop");
    });
    expect(() => {
      stopping.deleteRange({ from: NOW, to: NOW + DAY }, () => undefined);
    }).toThrow("stop");
    stopping.close();
    expect(query("SELECT COUNT(*) AS n FROM events WHERE type = 'focus'")[0]?.["n"]).toBe(0);
    // And the next prune finishes the merge, however little text it was.
    maintenance.prune({ textBefore: 0, activityBefore: 0, limitBytes: NO_LIMIT });
    expect(query("SELECT unmerged_chars AS n FROM app_state")[0]?.["n"]).toBe(0);
  });
});

describe("makePrivate", () => {
  it("removes the name, titles and text, and keeps the time", () => {
    store.insertBatch([
      focus(NOW, "Slack.exe", "secret channel"),
      text(NOW + 6_000, "Slack.exe", "secret words"),
      titleChange(NOW + 10_000, "Slack.exe", "secret other channel"),
      focus(NOW + MIN, "Code.exe"),
      focus(NOW + 2 * MIN, "SLACK.EXE", "secret shouting"),
      focus(NOW + 3 * MIN, "Code.exe"),
    ]);
    maintenance.makePrivate("slack.exe", () => undefined);
    expect(store.summarize({ from: NOW, to: NOW + 4 * MIN }).apps).toEqual([
      { app: null, excluded: true, activeMs: 2 * MIN, sessionCount: 2 },
      { app: "Code.exe", excluded: false, activeMs: 2 * MIN, sessionCount: 2 },
    ]);
    expect(found("secret")).toBe(0);
    expect(found("Code")).toBe(2);
    query("PRAGMA wal_checkpoint(TRUNCATE)");
    const file = readFileSync(path).toString("latin1").toLowerCase();
    expect(file.includes("secret")).toBe(false);
    expect(file.includes("slack.exe")).toBe(false);
    checkIndex();
  });
});

describe("deleteEverything", () => {
  it("leaves an empty, working database", () => {
    const run = store.startRun(NOW);
    store.insertBatch([focus(NOW, "Code.exe", "secret"), text(NOW + 1, "Code.exe", "secret too")]);
    pin(NOW, NOW + MIN);
    maintenance.deleteEverything(() => undefined);
    expect(store.hasActivity()).toBe(false);
    expect(query("SELECT * FROM pins")).toEqual([]);
    expect(query("SELECT run_id FROM runs")).toEqual([{ run_id: run.runId }]);
    expect(readFileSync(path).includes("secret")).toBe(false);

    store.insertBatch([focus(NOW, "Code.exe", "fresh"), text(NOW + 1, "Code.exe", "fresh text")]);
    expect(found("fresh")).toBe(1);
    maintenance.prune({ textBefore: NOW + DAY, activityBefore: 0, limitBytes: NO_LIMIT });
    checkIndex();
  });
});

describe("measure", () => {
  it("tells text from activity", () => {
    store.insertBatch([focus(NOW, "Code.exe"), text(NOW + 1, "Code.exe", words(1, 50_000))]);
    const { textBytes, activityBytes } = maintenance.measure();
    expect(textBytes).toBeGreaterThan(100_000);
    expect(activityBytes).toBeGreaterThan(0);
    expect(activityBytes).toBeLessThan(textBytes);
  });
});

it("an older database can shrink too, once it was opened", () => {
  const old = join(dir, "old.db");
  const db = new Database(old);
  db.exec("CREATE TABLE note (text TEXT); INSERT INTO note VALUES ('kept')");
  db.close();
  new SqliteEventStore(old).close();
  const again = new Database(old);
  expect(again.pragma("auto_vacuum", { simple: true })).toBe(2);
  expect(again.prepare("SELECT text FROM note").get()).toEqual({ text: "kept" });
  again.close();
});
