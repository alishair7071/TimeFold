import type { CaptureControl, NewEvent, Pause } from "@timefold/contracts";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventGate } from "../src/event-gate.js";
import { WriteTurn } from "../src/maintenance/write-turn.js";
import { PauseService } from "../src/pause-service.js";
import { StoreWriter } from "../src/store-writer.js";

const logger = pino({ level: "silent" });
const MIN = 60_000;
let stored: Pause | null;
let events: NewEvent[];
let sent: CaptureControl[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  stored = null;
  events = [];
  sent = [];
});
afterEach(() => {
  vi.useRealTimers();
});

async function start(): Promise<PauseService> {
  const service = new PauseService({
    store: {
      pause: () => stored,
      setPause: (pause) => {
        stored = pause;
      },
    },
    writer: new StoreWriter(new WriteTurn(), logger),
    gate: new EventGate(),
    addEvent: (event) => events.push(event),
    send: (control) => sent.push(control),
    logger,
  });
  await service.start();
  return service;
}

describe("PauseService", () => {
  it("pauses for a while and resumes by itself", async () => {
    const service = await start();
    await service.pause(15 * MIN);
    expect(service.current).toEqual({ since: 1_000_000, until: 1_000_000 + 15 * MIN });
    expect(stored).toEqual(service.current);

    await vi.advanceTimersByTimeAsync(14 * MIN);
    expect(service.current).not.toBeNull();
    await vi.advanceTimersByTimeAsync(MIN + 1_000);
    expect(service.current).toBeNull();
    expect(stored).toBeNull();
    expect(events.map(({ type }) => type)).toEqual(["capture_paused", "capture_resumed"]);
    // Core's event and the message carry the same time, so the answer comes after it.
    expect(sent).toEqual([
      { v: 1, type: "pause", ts: events[0]?.ts },
      { v: 1, type: "resume", ts: events[1]?.ts },
    ]);
    service.stop();
  });

  it("goes on after a restart, and still ends on time", async () => {
    stored = { since: 900_000, until: 1_000_000 + 5 * MIN };
    const service = await start();
    expect(service.current).toEqual(stored);
    expect(events).toEqual([{ type: "capture_paused", ts: 1_000_000 }]);
    await vi.advanceTimersByTimeAsync(5 * MIN + 1_000);
    expect(service.current).toBeNull();
    service.stop();
  });

  it("ends at startup if its time passed while TimeFold was closed", async () => {
    stored = { since: 1, until: 999_999 };
    const service = await start();
    expect(service.current).toBeNull();
    expect(events).toEqual([{ type: "capture_resumed", ts: 1_000_000 }]);
    service.stop();
  });

  it("without an end, waits for you", async () => {
    const service = await start();
    await service.pause(null);
    await vi.advanceTimersByTimeAsync(120 * MIN);
    expect(service.current).toEqual({ since: 1_000_000, until: null });
    await service.resume();
    expect(service.current).toBeNull();
    service.stop();
  });

  it("changing the end is not a new pause", async () => {
    const service = await start();
    await service.pause(15 * MIN);
    await vi.advanceTimersByTimeAsync(MIN);
    await service.pause(60 * MIN);
    expect(service.current).toEqual({ since: 1_000_000, until: 1_000_000 + 61 * MIN });
    expect(events).toHaveLength(1);
    await service.resume();
    await service.resume();
    expect(events).toHaveLength(2);
    service.stop();
  });
});
