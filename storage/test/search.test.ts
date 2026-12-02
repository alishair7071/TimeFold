import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NewEvent } from "@timefold/contracts";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyMigrations, loadMigrations } from "../src/migration-runner.js";
import { FIRST_SNAPSHOT_ID, MARK_END, MARK_START } from "../src/search-queries.js";
import { SqliteEventStore } from "../src/sqlite-event-store.js";

const T0 = Date.UTC(2026, 10, 27, 9);
const SEC = 1_000;
const DAY = 24 * 60 * 60 * SEC;
const at = (seconds: number): number => T0 + seconds * SEC;

let dir: string;
let store: SqliteEventStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-search-"));
  store = new SqliteEventStore(join(dir, "timefold.db"));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function focus(ts: number, app: string, title: string): NewEvent {
  return { v: 1, type: "focus", ts, pid: 1, app, exe_path: null, title, excluded: false };
}
function titleChange(ts: number, app: string, title: string): NewEvent {
  return { v: 1, type: "title_change", ts, pid: 1, app, exe_path: null, title };
}
function text(ts: number, app: string, title: string, body: string): NewEvent {
  return {
    v: 1,
    type: "text_snapshot",
    ts,
    pid: 1,
    app,
    exe_path: null,
    title,
    text: body,
    text_hash: "a".repeat(64),
    char_count: body.length,
    truncated: false,
  };
}
const search = (match: string, options: { app?: string; from?: number; to?: number } = {}) =>
  store.search({ match, from: 0, to: at(10_000), limit: 30, offset: 0, ...options });
const browse = (
  contains: string,
  options: { app?: string; from?: number; to?: number; limit?: number; offset?: number } = {},
) => store.browse({ contains, from: 0, to: at(10_000), limit: 30, offset: 0, ...options });

describe("storing texts", () => {
  it("links a text to the focus event before it, also in the same batch", () => {
    // The text comes first in the batch on purpose.
    store.insertBatch([
      text(at(6), "chrome.exe", "Invoice", "payment terms"),
      focus(at(0), "chrome.exe", "Invoice"),
      focus(at(20), "Code.exe", "main.ts"),
    ]);
    const hit = search('"payment"').hits[0];
    expect(hit?.session).toMatchObject({ startedAt: at(0), endedAt: at(20) });
    expect(hit?.snapshotId).toBeGreaterThan(FIRST_SNAPSHOT_ID);
    expect(store.snapshot(hit?.snapshotId ?? 0)?.text).toBe("payment terms");
    // Texts are not events.
    expect(store.listEvents({ limit: 10 })).toHaveLength(2);
  });

  it("reports a text with no focus event before it, and keeps the rest of the batch", () => {
    const result = store.insertBatch([
      text(at(0), "chrome.exe", "Early", "orphan text"),
      focus(at(5), "chrome.exe", "Later"),
    ]);
    expect(result).toEqual({ snapshotsWithoutFocus: 1 });
    expect(search('"orphan"').hits).toEqual([]);
    expect(store.listEvents({ limit: 10 })).toHaveLength(1);
  });
});

describe("search", () => {
  beforeEach(() => {
    store.insertBatch([
      focus(at(0), "chrome.exe", "Inbox"),
      titleChange(at(30), "chrome.exe", "Invoice template"),
      text(at(10), "chrome.exe", "Inbox", "hello from the team"),
      text(at(40), "chrome.exe", "Invoice template", "The INVOICE is due in 30 days"),
      text(at(80), "chrome.exe", "Invoice template", "The invoice was paid"),
      focus(at(120), "Code.exe", "invoice.ts"),
      focus(at(180), "slack.exe", "#general"),
    ]);
  });

  it("gives one result per session, with the best text and a count", () => {
    const { hits, nextOffset, capped } = search('"invoice"');
    expect(hits.map((h) => [h.app, h.snapshotId !== null, h.matchCount])).toEqual([
      ["chrome.exe", true, 3], // two texts and a title
      ["Code.exe", false, 1], // title only
    ]);
    expect(hits[1]?.markedText).toBeNull();
    expect(hits[1]?.markedTitle).toBe("\u0002invoice\u0003.ts");
    expect(nextOffset).toBeNull();
    expect(capped).toBe(false);
  });

  it("finds parts of words in any case, and needs every term", () => {
    expect(search('"voic"').hits).toHaveLength(2);
    expect(search('"invoice" "paid"').hits).toHaveLength(1);
    expect(search('"invoice" "nowhere"').hits).toEqual([]);
    expect(search('"was paid"').hits).toHaveLength(1);
    expect(search('"paid was"').hits).toEqual([]);
  });

  it("filters by app and time", () => {
    expect(search('"invoice"', { app: "Code.exe" }).hits.map((h) => h.app)).toEqual(["Code.exe"]);
    expect(search('"invoice"', { from: at(50), to: at(100) }).hits).toMatchObject([
      { app: "chrome.exe", matchCount: 1, ts: at(80) },
    ]);
    expect(search('"invoice"', { from: at(5_000) }).hits).toEqual([]);
  });

  it("pages through the results", () => {
    const page = store.search({ match: '"invoice"', from: 0, to: at(10_000), limit: 1, offset: 0 });
    expect(page.hits).toHaveLength(1);
    const next = store.search({
      match: '"invoice"',
      from: 0,
      to: at(10_000),
      limit: 1,
      offset: page.nextOffset ?? -1,
    });
    expect(next.hits.map((h) => h.app)).toEqual(["Code.exe"]);
    expect(next.nextOffset).toBeNull();
  });

  it("prefers the recent of two equal matches", () => {
    store.insertBatch([
      focus(at(0) - 60 * DAY, "a.exe", "old"),
      text(at(6) - 60 * DAY, "a.exe", "old", "unicorn sighting"),
      focus(at(60) - 60 * DAY, "a.exe", "x"),
      focus(at(400), "b.exe", "new"),
      text(at(406), "b.exe", "new", "unicorn sighting"),
      focus(at(500), "a.exe", "x"),
    ]);
    expect(search('"unicorn"').hits.map((h) => h.app)).toEqual(["b.exe", "a.exe"]);
  });

  it("drops title matches of visits too short to be a session", () => {
    store.insertBatch([
      focus(at(600), "a.exe", "flyby window"),
      focus(at(601), "b.exe", "stays"),
      focus(at(700), "c.exe", "x"),
    ]);
    expect(search('"flyby"').hits).toEqual([]);
  });

  it("keeps a text whose session turned out to be idle, as a moment", () => {
    store.insertBatch([
      focus(at(600), "a.exe", "Article"),
      text(at(606), "a.exe", "Article", "passive reading"),
      // Backdated to the last input, half a second after the window came up.
      { v: 1, type: "idle_start", ts: at(600) + 500 },
    ]);
    expect(search('"passive"').hits).toMatchObject([{ session: null, ts: at(606) }]);
  });

  it("marks every match in a snapshot", () => {
    const id = search('"invoice"').hits[0]?.snapshotId ?? 0;
    expect(store.markedSnapshot(id, '"invoice"')).toContain(MARK_START);
    expect(store.markedSnapshot(id, '"absent"')).toBeNull();
  });

  it("finds a session's newest text, and an earlier visit's", () => {
    const session = search('"invoice"').hits[0];
    expect(store.sessionSnapshot(session?.focusEventId ?? 0)?.ts).toBe(at(80));
    const page = { app: "chrome.exe", title: "Inbox" };
    expect(store.earlierSnapshot(page, { from: at(0), to: at(1_000) })?.ts).toBe(at(10));
    expect(store.earlierSnapshot(page, { from: at(0), to: at(5) })).toBeNull();
  });
});

describe("migration 004", () => {
  it("makes titles recorded before it searchable, and changes no event", () => {
    const real = fileURLToPath(new URL("../migrations/", import.meta.url));
    const before = join(dir, "before");
    mkdirSync(before);
    for (const file of readdirSync(real).filter((name) => name < "004")) {
      copyFileSync(join(real, file), join(before, file));
    }
    const path = join(dir, "phase3.db");
    const db = new Database(path);
    applyMigrations(db, loadMigrations(before));
    const insert = db.prepare(
      "INSERT INTO events (type, ts, pid, app, title) VALUES (?, ?, 1, 'a.exe', ?)",
    );
    insert.run("focus", at(0), "Budget spreadsheet");
    insert.run("title_change", at(5), "Holiday plans");
    insert.run("focus", at(60), "");
    const columns = "id, type, ts, pid, app, exe_path, title";
    const rows = db.prepare(`SELECT ${columns} FROM events`).all();
    db.close();

    const upgraded = new SqliteEventStore(path);
    expect(upgraded.migrationReport.applied).toEqual([4, 5]);
    const find = (match: string) =>
      upgraded.search({ match, from: 0, to: at(100), limit: 5, offset: 0 }).hits;
    expect(find('"budget"')).toHaveLength(1);
    expect(find('"holiday"')).toMatchObject([{ snapshotId: null, app: "a.exe" }]);
    upgraded.close();

    const check = new Database(path);
    expect(check.prepare(`SELECT ${columns} FROM events`).all()).toEqual(rows);
    // FTS5's own check that the index matches its content.
    check.exec("INSERT INTO search_index (search_index, rank) VALUES ('integrity-check', 1)");
    // Deleting an event takes its title out of the index (retention will need it).
    check.exec("DELETE FROM events WHERE title = 'Budget spreadsheet'");
    check.exec("INSERT INTO search_index (search_index, rank) VALUES ('integrity-check', 1)");
    check.close();
  });
});

describe("browsing, where the index can't reach", () => {
  beforeEach(() => {
    store.insertBatch([
      focus(at(0), "chrome.exe", "Invoice"),
      text(at(6), "chrome.exe", "Invoice", "payment terms"),
      focus(at(100), "Code.exe", "main.ts"),
      text(at(106), "Code.exe", "main.ts", "const total = 2"),
      focus(at(200), "slack.exe", "general"),
    ]);
  });

  it("answers an empty search with everything, newest first", () => {
    const { hits } = browse("");
    expect(hits.map((hit) => hit.app)).toEqual(["slack.exe", "Code.exe", "chrome.exe"]);
    // Nothing matched, so nothing is marked.
    expect(hits.every((hit) => !hit.markedTitle.includes(MARK_START))).toBe(true);
  });

  it("finds one and two characters, which are shorter than the index holds", () => {
    expect(search('"to"').hits).toHaveLength(0);
    expect(browse("to").hits.map((hit) => hit.app)).toEqual(["Code.exe"]);
    expect(browse("n").hits.map((hit) => hit.app)).toEqual(["slack.exe", "Code.exe", "chrome.exe"]);
  });

  it("marks what it found, in titles and in texts", () => {
    const hit = browse("ta").hits[0];
    expect(hit?.markedText).toBe(`const to${MARK_START}ta${MARK_END}l = 2`);
    expect(browse("vo").hits[0]?.markedTitle).toBe(`In${MARK_START}vo${MARK_END}ice`);
  });

  it("ignores case, filters by app and by time, and pages", () => {
    expect(browse("INVOICE").hits).toHaveLength(1);
    expect(browse("", { app: "Code.exe" }).hits.map((hit) => hit.app)).toEqual(["Code.exe"]);
    expect(browse("", { from: at(150) }).hits.map((hit) => hit.app)).toEqual(["slack.exe"]);
    const page = browse("", { limit: 2 });
    expect(page.hits).toHaveLength(2);
    expect(page.nextOffset).toBe(2);
    expect(browse("", { limit: 2, offset: 2 }).hits.map((hit) => hit.app)).toEqual(["chrome.exe"]);
  });
});
