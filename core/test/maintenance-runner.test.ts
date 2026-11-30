import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NewEvent } from "@timefold/contracts";
import { SqliteEventStore } from "@timefold/storage";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EventBatcher } from "../src/event-batcher.js";
import { EventGate } from "../src/event-gate.js";
import { HistoryEraser } from "../src/maintenance/history-eraser.js";
import { MaintenanceRunner } from "../src/maintenance/maintenance-runner.js";
import { WriteTurn } from "../src/maintenance/write-turn.js";
import { StoreWriter } from "../src/store-writer.js";

// Real worker threads on a real database file.
const logger = pino({ level: "silent" });
const NOW = Date.UTC(2026, 10, 30, 12);
const MIN = 60_000;

let dir: string;
let store: SqliteEventStore;
let writer: StoreWriter;
let runner: MaintenanceRunner;
let batcher: EventBatcher;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-runner-"));
  const dbPath = join(dir, "timefold.db");
  store = new SqliteEventStore(dbPath);
  const turn = new WriteTurn();
  writer = new StoreWriter(turn, logger);
  runner = new MaintenanceRunner({ dbPath, turn, logger, execArgv: ["--import", "tsx"] });
  batcher = new EventBatcher({ store, writer, logger });
});
afterEach(async () => {
  await runner.close();
  await batcher.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function focus(ts: number, app: string): NewEvent {
  return { v: 1, type: "focus", ts, pid: 1, app, exe_path: null, title: app, excluded: false };
}
function texts(from: number, count: number): NewEvent[] {
  let state = 7;
  return Array.from({ length: count }, (_, i): NewEvent => {
    let body = "";
    while (body.length < 2_000) {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      body += `${state.toString(36)} `;
    }
    return {
      ...{ v: 1, type: "text_snapshot", ts: from + i, pid: 1, app: "a.exe", exe_path: null },
      ...{ title: "a", text: body, text_hash: "a".repeat(64) },
      ...{ char_count: body.length, truncated: false },
    };
  });
}
const prune = {
  kind: "prune",
  options: { textBefore: NOW, activityBefore: 0, limitBytes: Number.MAX_SAFE_INTEGER },
} as const;

describe("MaintenanceRunner", { timeout: 60_000 }, () => {
  it("core keeps writing while a prune runs", async () => {
    store.insertBatch([focus(NOW - MIN, "a.exe"), ...texts(NOW - MIN + 1, 1_500)]);
    const pruned = runner.run(prune);
    expect(runner.cleaning).toBe(true);

    let written = 0;
    let longestBlock = 0;
    while (runner.cleaning) {
      const startedAt = performance.now();
      batcher.add(focus(NOW + written, "b.exe"));
      const flushed = batcher.flush();
      // What ran synchronously: the event loop was blocked for this long.
      longestBlock = Math.max(longestBlock, performance.now() - startedAt);
      await flushed;
      written += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(await pruned).toEqual({ kind: "done", pruned: { texts: 1_500, events: 0 } });
    expect(written).toBeGreaterThan(5);
    expect(store.listEvents({ limit: 10_000 })).toHaveLength(written + 1);
    // Not a benchmark: other tests run at the same time. Without the worker, this is
    // the length of the whole prune.
    expect(longestBlock).toBeLessThan(1_000);
    expect(writer.longestWaitMs).toBeLessThan(2_000);
  });

  it("what you ask for goes before a prune under way", async () => {
    store.insertBatch([focus(NOW - MIN, "a.exe"), ...texts(NOW - MIN + 1, 1_500)]);
    const order: string[] = [];
    const pruned = runner.run(prune).then((outcome) => order.push(`prune ${outcome.kind}`));
    const deleted = runner
      .run({ kind: "range", from: NOW - 2 * MIN, to: NOW }, () => order.push("hidden"))
      .then((outcome) => order.push(`range ${outcome.kind}`));
    await Promise.all([pruned, deleted]);
    expect(order).toEqual(["prune stopped", "hidden", "range done"]);
    expect(store.hasActivity()).toBe(false);
  });

  it("reports a failure, and goes on with the next job", async () => {
    const missing = new MaintenanceRunner({
      dbPath: join(dir, "missing.db"),
      turn: new WriteTurn(),
      logger,
      execArgv: ["--import", "tsx"],
    });
    await expect(missing.run({ kind: "measure" })).rejects.toThrow();
    await expect(missing.run({ kind: "measure" })).rejects.toThrow();
    const outcome = await runner.run({ kind: "measure" });
    expect(outcome).toMatchObject({ kind: "done" });
  });
});

describe("HistoryEraser", { timeout: 60_000 }, () => {
  function eraser(gate: EventGate, refocused: number[], paused = false): HistoryEraser {
    return new HistoryEraser({
      runner,
      gate,
      batcher,
      icons: { remove: () => Promise.resolve(), removeAll: () => Promise.resolve() },
      pause: () => (paused ? { since: 1, until: null } : null),
      refocus: (ts) => refocused.push(ts),
      onDeleted: () => undefined,
      now: () => NOW,
    });
  }

  it("deletes the last hour, events still in memory and still on their way included", async () => {
    const gate = new EventGate();
    const refocused: number[] = [];
    batcher.add(focus(NOW - 90 * MIN, "Code.exe"));
    await batcher.flush();
    batcher.add(focus(NOW - MIN, "chrome.exe")); // not stored yet
    await eraser(gate, refocused).erase({ kind: "recent", ms: 60 * MIN });

    expect(gate.admit(focus(NOW - 1, "late.exe") as never)).toBeNull();
    expect(refocused).toEqual([NOW]);
    batcher.add(focus(NOW, "chrome.exe"));
    await batcher.flush();
    const sessions = store.listSessions({ from: 0, to: NOW + MIN, limit: 10 });
    expect(sessions.map((s) => [s.app, s.start, s.end])).toEqual([
      ["chrome.exe", NOW, NOW + MIN],
      ["Code.exe", NOW - 90 * MIN, NOW - 60 * MIN],
    ]);
  });

  it("deleting everything keeps a pause going", async () => {
    batcher.add(focus(NOW - MIN, "Code.exe"));
    await eraser(new EventGate(), [], true).erase({ kind: "everything" });
    await batcher.flush();
    expect(store.listEvents({ limit: 10 })).toMatchObject([{ type: "capture_paused", ts: NOW }]);
  });
});
