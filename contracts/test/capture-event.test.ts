import { describe, expect, it } from "vitest";
import { CaptureEvent, PROTOCOL_VERSION } from "../src/index.js";

const valid = {
  v: PROTOCOL_VERSION,
  type: "focus",
  ts: 1_764_345_600_123,
  pid: 4120,
  app: "chrome.exe",
  title: "TimeFold — GitHub",
} as const;

describe("CaptureEvent", () => {
  it("accepts a valid focus event", () => {
    expect(CaptureEvent.parse(valid)).toEqual(valid);
  });

  it("accepts a null app (process could not be opened)", () => {
    expect(CaptureEvent.safeParse({ ...valid, app: null }).success).toBe(true);
  });

  it("accepts an empty title (e.g. the desktop)", () => {
    expect(CaptureEvent.safeParse({ ...valid, title: "" }).success).toBe(true);
  });

  it.each([
    ["wrong protocol version", { ...valid, v: PROTOCOL_VERSION + 1 }],
    ["unknown event type", { ...valid, type: "teleport" }],
    [
      "missing title",
      { v: valid.v, type: valid.type, ts: valid.ts, pid: valid.pid, app: valid.app },
    ],
    ["fractional timestamp", { ...valid, ts: 1.5 }],
    ["negative timestamp", { ...valid, ts: -1 }],
    ["timestamp as string", { ...valid, ts: "1764345600123" }],
    ["unexpected extra field", { ...valid, extra: true }],
    ["not an object", "focus"],
    ["null", null],
  ])("rejects %s", (_label, input) => {
    expect(CaptureEvent.safeParse(input).success).toBe(false);
  });
});
