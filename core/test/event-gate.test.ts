import type { CaptureEvent } from "@timefold/contracts";
import { describe, expect, it } from "vitest";
import { EventGate } from "../src/event-gate.js";

const focus = (ts: number, app: string | null = "Slack.exe"): CaptureEvent => ({
  ...{ v: 1, type: "focus", ts, pid: 7, app, exe_path: null, title: "secret", excluded: false },
});
const title = (ts: number): CaptureEvent => ({
  ...{ v: 1, type: "title_change", ts, pid: 7, app: "Slack.exe", exe_path: null, title: "secret" },
});
const text = (ts: number): CaptureEvent => ({
  ...{ v: 1, type: "text_snapshot", ts, pid: 7, app: "Slack.exe", exe_path: null, title: "t" },
  ...{ text: "secret", text_hash: "a".repeat(64), char_count: 6, truncated: false },
});
const idle = (ts: number): CaptureEvent => ({ v: 1, type: "idle_start", ts });

describe("EventGate", () => {
  it("lets everything through by default", () => {
    const gate = new EventGate();
    for (const event of [focus(1), title(1), text(1), idle(1)]) {
      expect(gate.admit(event)).toEqual(event);
    }
  });

  it("makes an excluded app private, whatever the case of its name", () => {
    const gate = new EventGate();
    gate.configure(["slack.exe"], true);
    expect(gate.admit(focus(1))).toEqual({
      ...{ v: 1, type: "focus", ts: 1, pid: null, app: null, exe_path: null },
      ...{ title: null, excluded: true },
    });
    expect(gate.admit(title(1))).toBeNull();
    expect(gate.admit(text(1))).toBeNull();
    expect(gate.admit(focus(1, "Code.exe"))).toEqual(focus(1, "Code.exe"));
    expect(gate.admit(focus(1, null))).toEqual(focus(1, null));
  });

  it("stores no text while text reading is off", () => {
    const gate = new EventGate();
    gate.configure([], false);
    expect(gate.admit(text(1))).toBeNull();
    expect(gate.admit(focus(1))).toEqual(focus(1));
  });

  it("stores nothing during a pause, also what arrives late", () => {
    const gate = new EventGate();
    gate.pause(100);
    expect(gate.admit(focus(99))).toEqual(focus(99)); // from before the pause
    expect(gate.admit(focus(100))).toBeNull();
    expect(gate.admit(idle(150))).toBeNull();
    gate.resume(200);
    expect(gate.admit(title(150))).toBeNull();
    expect(gate.admit(focus(200))).toEqual(focus(200));
  });

  it("turns away what belongs to deleted history, but not the pauses in it", () => {
    const gate = new EventGate();
    gate.turnAway({ from: 100, to: 200 });
    for (const event of [focus(150), title(150), text(199)]) expect(gate.admit(event)).toBeNull();
    expect(gate.admit(idle(150))).toEqual(idle(150));
    expect(gate.admit(focus(200))).toEqual(focus(200));
    expect(gate.admit(focus(99))).toEqual(focus(99));
  });
});
