import { Writable } from "node:stream";
import type { NewEvent } from "@timefold/contracts";
import type { InsertResult } from "@timefold/storage";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventBatcher } from "../src/event-batcher.js";

const event = (ts: number): NewEvent => ({ v: 1, type: "idle_start", ts });

/** A store that records each batch, and fails the first `failures` calls. */
function recordingStore(failures = 0, snapshotsWithoutFocus = 0) {
  const batches: number[][] = [];
  let failuresLeft = failures;
  return {
    batches,
    insertBatch(events: readonly NewEvent[]): InsertResult {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        throw new Error("SQLITE_BUSY");
      }
      batches.push(events.map((e) => e.ts));
      return { snapshotsWithoutFocus };
    },
  };
}

/** A real pino logger whose JSON lines are collected for assertions. */
function collectingLogger() {
  const lines: { level: number; msg: string; size?: number }[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(JSON.parse(chunk.toString()) as (typeof lines)[number]);
      done();
    },
  });
  return { lines, logger: pino({ level: "info" }, stream) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("EventBatcher", () => {
  it("flushes when the batch is full", () => {
    const store = recordingStore();
    const batcher = new EventBatcher({ store, logger: collectingLogger().logger, maxEvents: 3 });
    batcher.add(event(1));
    batcher.add(event(2));
    expect(store.batches).toEqual([]);
    batcher.add(event(3));
    expect(store.batches).toEqual([[1, 2, 3]]);
  });

  it("flushes 2 s after the first waiting event, not after the last", () => {
    const store = recordingStore();
    const batcher = new EventBatcher({ store, logger: collectingLogger().logger });
    batcher.add(event(1));
    vi.advanceTimersByTime(1_500);
    batcher.add(event(2));
    vi.advanceTimersByTime(499);
    expect(store.batches).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(store.batches).toEqual([[1, 2]]);
  });

  it("flushes what is waiting on close", () => {
    const store = recordingStore();
    const batcher = new EventBatcher({ store, logger: collectingLogger().logger });
    batcher.add(event(1));
    batcher.close();
    expect(store.batches).toEqual([[1]]);
    vi.advanceTimersByTime(5_000);
    expect(store.batches).toEqual([[1]]);
  });

  it("retries a failed batch once", () => {
    const store = recordingStore(1);
    const { logger, lines } = collectingLogger();
    const batcher = new EventBatcher({ store, logger });
    batcher.add(event(1));
    batcher.close();
    expect(store.batches).toEqual([[1]]);
    expect(lines.map((l) => l.msg)).toEqual([
      "batch write failed; retrying once",
      "batch write succeeded on retry",
    ]);
  });

  it("announces a stored batch with its real time range, backdated events included", () => {
    const stored: unknown[] = [];
    const batcher = new EventBatcher({
      store: recordingStore(1),
      logger: collectingLogger().logger,
      onStored: (change) => stored.push(change),
    });
    batcher.add(event(50));
    batcher.add(event(10));
    batcher.flush();
    expect(stored).toEqual([{ from: 10, to: 50 }]);
  });

  it("never announces a batch that was lost", () => {
    const stored: unknown[] = [];
    const batcher = new EventBatcher({
      store: recordingStore(2),
      logger: collectingLogger().logger,
      onStored: (change) => stored.push(change),
    });
    batcher.add(event(1));
    batcher.flush();
    expect(stored).toEqual([]);
  });

  it("logs texts that could not be linked to a focus event", () => {
    const { logger, lines } = collectingLogger();
    const batcher = new EventBatcher({ store: recordingStore(0, 2), logger });
    batcher.add(event(1));
    batcher.flush();
    expect(lines).toMatchObject([{ level: 50, count: 2 }]);
  });

  it("logs a batch that fails twice with its size, then carries on", () => {
    const store = recordingStore(2);
    const { logger, lines } = collectingLogger();
    const batcher = new EventBatcher({ store, logger });
    batcher.add(event(1));
    batcher.add(event(2));
    batcher.flush();
    expect(lines.at(-1)).toMatchObject({
      level: 50,
      size: 2,
      msg: "batch write failed twice; these events are lost",
    });

    batcher.add(event(3));
    batcher.flush();
    expect(store.batches).toEqual([[3]]);
  });
});
