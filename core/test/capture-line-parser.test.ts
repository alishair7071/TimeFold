import { PROTOCOL_VERSION } from "@timefold/contracts";
import { describe, expect, it } from "vitest";
import { parseCaptureLine } from "../src/capture/capture-line-parser.js";

const event = {
  v: PROTOCOL_VERSION,
  type: "focus",
  ts: 1_764_345_600_123,
  pid: 4120,
  app: "Code.exe",
  exe_path: "C:\\Program Files\\Microsoft VS Code\\Code.exe",
  title: "main.ts — TimeFold",
  excluded: false,
};

describe("parseCaptureLine", () => {
  it("returns a valid event", () => {
    expect(parseCaptureLine(JSON.stringify(event))).toEqual({ kind: "event", event });
  });

  it.each(["", "   ", "\t"])("treats %j as blank", (line) => {
    expect(parseCaptureLine(line)).toEqual({ kind: "blank" });
  });

  it.each([
    ["truncated JSON", '{"v":1,"type":"fo', /invalid JSON/],
    ["plain text", "Traceback (most recent call last):", /invalid JSON/],
    ["binary noise", "\u0000\u0001ÿ", /invalid JSON/],
    ["a JSON array", "[1,2,3]", /contract violation/],
    ["a JSON number", "42", /contract violation/],
    ["missing field", JSON.stringify({ ...event, title: undefined }), /contract violation: title/],
    ["wrong type", JSON.stringify({ ...event, type: "nope" }), /contract violation/],
    ["newer protocol", JSON.stringify({ ...event, v: PROTOCOL_VERSION + 1 }), /protocol mismatch/],
  ])("rejects %s without throwing", (_label, line, reason) => {
    const parsed = parseCaptureLine(line);
    expect(parsed.kind).toBe("rejected");
    if (parsed.kind === "rejected") expect(parsed.reason).toMatch(reason);
  });
});
