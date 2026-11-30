import { describe, expect, it } from "vitest";
import {
  CaptureEvent,
  MAX_RANGE_MS,
  PROTOCOL_VERSION,
  SessionsQuery,
  StoredEvent,
  SummaryQuery,
} from "../src/index.js";

const identity = {
  v: PROTOCOL_VERSION,
  type: "focus",
  ts: 1_764_345_600_123,
  pid: 4120,
  app: "chrome.exe",
  exe_path: String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
  title: "TimeFold — GitHub",
} as const;
const valid = { ...identity, excluded: false } as const;

describe("CaptureEvent", () => {
  it("accepts a valid focus event", () => {
    expect(CaptureEvent.parse(valid)).toEqual(valid);
  });

  it("accepts a null app and exe_path (process could not be opened)", () => {
    expect(CaptureEvent.safeParse({ ...valid, app: null, exe_path: null }).success).toBe(true);
  });

  it("accepts an empty title (e.g. the desktop)", () => {
    expect(CaptureEvent.safeParse({ ...valid, title: "" }).success).toBe(true);
  });

  it("an excluded focus names nothing, and any other names its window", () => {
    const nothing = { pid: null, app: null, exe_path: null, title: null };
    expect(CaptureEvent.safeParse({ ...valid, ...nothing, excluded: true }).success).toBe(true);
    expect(CaptureEvent.safeParse({ ...valid, excluded: true }).success).toBe(false);
    expect(CaptureEvent.safeParse({ ...valid, ...nothing, pid: 4, excluded: true }).success).toBe(
      false,
    );
    expect(CaptureEvent.safeParse({ ...valid, title: null }).success).toBe(false);
  });

  it("accepts a title_change with the same identity fields as focus", () => {
    const event = { ...identity, type: "title_change", title: "Inbox (3)" };
    expect(CaptureEvent.parse(event)).toEqual(event);
  });

  it("accepts a text snapshot, and rejects one without text or with a bad hash", () => {
    const snapshot = {
      ...identity,
      type: "text_snapshot",
      text: "hello",
      text_hash: "a".repeat(64),
      char_count: 5,
      truncated: false,
    };
    expect(CaptureEvent.parse(snapshot)).toEqual(snapshot);
    expect(CaptureEvent.safeParse({ ...snapshot, text: "" }).success).toBe(false);
    expect(CaptureEvent.safeParse({ ...snapshot, text_hash: "nope" }).success).toBe(false);
    // Texts are not events in storage.
    expect(StoredEvent.safeParse({ ...snapshot, id: 1, v: undefined }).success).toBe(false);
  });

  it.each([
    "idle_start",
    "idle_end",
    "session_lock",
    "session_unlock",
    "system_suspend",
    "system_resume",
  ])("accepts a bare %s event", (type) => {
    const event = { v: PROTOCOL_VERSION, type, ts: valid.ts };
    expect(CaptureEvent.parse(event)).toEqual(event);
  });

  it.each([
    ["wrong protocol version", { ...valid, v: PROTOCOL_VERSION + 1 }],
    ["unknown event type", { ...valid, type: "teleport" }],
    ["focus without exe_path", { ...valid, exe_path: undefined }],
    [
      "missing title",
      { v: valid.v, type: valid.type, ts: valid.ts, pid: valid.pid, app: valid.app },
    ],
    ["fractional timestamp", { ...valid, ts: 1.5 }],
    ["negative timestamp", { ...valid, ts: -1 }],
    ["timestamp as string", { ...valid, ts: "1764345600123" }],
    ["unexpected extra field", { ...valid, extra: true }],
    ["presence event with a title", { v: PROTOCOL_VERSION, type: "idle_start", ts: 1, title: "" }],
    // Core writes these itself; capture must never be able to claim them.
    ["capture_started from capture", { v: PROTOCOL_VERSION, type: "capture_started", ts: 1 }],
    ["not an object", "focus"],
    ["null", null],
  ])("rejects %s", (_label, input) => {
    expect(CaptureEvent.safeParse(input).success).toBe(false);
  });
});

describe("StoredEvent", () => {
  it("accepts a phase 1 focus row (no exe_path column yet, read back as null)", () => {
    const row = {
      ...{ id: 7, type: "focus", ts: 1, pid: 4, app: "code.exe" },
      ...{ exe_path: null, title: "", excluded: false },
    };
    expect(StoredEvent.parse(row)).toEqual(row);
  });

  it("accepts core's own events", () => {
    expect(StoredEvent.safeParse({ id: 1, type: "capture_started", ts: 1, pid: 9 }).success).toBe(
      true,
    );
    expect(
      StoredEvent.safeParse({ id: 2, type: "capture_stopped", ts: 1, pid: null }).success,
    ).toBe(true);
  });

  it("rejects a stored event that still carries the wire version", () => {
    expect(StoredEvent.safeParse({ id: 1, v: 1, type: "idle_end", ts: 1 }).success).toBe(false);
  });
});

describe("time ranges", () => {
  it("coerces query-string numbers", () => {
    expect(SummaryQuery.parse({ from: "1000", to: "2000" })).toEqual({ from: 1000, to: 2000 });
  });

  it.each([
    ["to before from", { from: "2000", to: "1000" }],
    ["empty range", { from: "1000", to: "1000" }],
    ["over 31 days", { from: "0", to: String(MAX_RANGE_MS + 1) }],
    ["not a number", { from: "today", to: "2000" }],
    ["fractional", { from: "1.5", to: "2000" }],
  ])("rejects %s", (_label, query) => {
    expect(SummaryQuery.safeParse(query).success).toBe(false);
  });

  it("accepts exactly 31 days, and applies the sessions limit default", () => {
    expect(SessionsQuery.parse({ from: "0", to: String(MAX_RANGE_MS) })).toEqual({
      from: 0,
      to: MAX_RANGE_MS,
      limit: 50,
    });
  });
});
