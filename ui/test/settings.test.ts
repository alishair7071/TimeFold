import { describe, expect, it } from "vitest";
import { formatBytes } from "../src/format-bytes";
import { hotkeyFromKeys, HOTKEY_KEYS, toHotkey } from "../src/hotkey-from-keys";
import { knownUse } from "../src/known-shortcuts";
import {
  deletesMore,
  formatDays,
  withActivityDays,
  withTextDays,
  type Retention,
} from "../src/settings/retention";

const keys = (code: string, held: string) => ({
  code,
  ctrlKey: held.includes("c"),
  altKey: held.includes("a"),
  shiftKey: held.includes("s"),
  metaKey: held.includes("m"),
});

describe("hotkeyFromKeys", () => {
  it.each([
    ["KeyT", "ca", "Ctrl+Alt+T"],
    ["Digit5", "cs", "Ctrl+Shift+5"],
    ["ArrowUp", "a", "Alt+Up"],
    ["F12", "cas", "Ctrl+Alt+Shift+F12"],
    ["Space", "cs", "Ctrl+Shift+Space"],
  ])("%s with %s is %s", (code, held, hotkey) => {
    expect(hotkeyFromKeys(keys(code, held))).toBe(hotkey);
  });

  it.each([
    ["KeyT", ""],
    ["KeyT", "s"],
    ["KeyT", "cm"],
    ["ControlLeft", "c"],
    ["Escape", "c"],
    ["Tab", "a"],
  ])("%s with %j is none", (code, held) => {
    expect(hotkeyFromKeys(keys(code, held))).toBeNull();
  });

  it("every key offered makes a valid hotkey", () => {
    for (const key of HOTKEY_KEYS) expect(toHotkey(true, true, false, key)).not.toBeNull();
  });
});

describe("knownUse", () => {
  it.each(["Ctrl+Shift+P", "Ctrl+P", "Ctrl+C", "Alt+F4", "Ctrl+Shift+Space"])(
    "warns about %s",
    (hotkey) => {
      expect(knownUse(hotkey)).not.toBeNull();
    },
  );
  it.each(["Ctrl+Alt+T", "Ctrl+Alt+Space"])("is fine with %s", (hotkey) => {
    expect(knownUse(hotkey)).toBeNull();
  });
});

describe("retention", () => {
  const current: Retention = {
    textRetentionDays: 60,
    activityRetentionDays: 365,
    storageLimitGb: 10,
  };

  it("text never outlives the activity it belongs to", () => {
    expect(withTextDays({ ...current, activityRetentionDays: 90 }, 180)).toMatchObject({
      textRetentionDays: 180,
      activityRetentionDays: 180,
    });
    expect(withActivityDays(current, 30)).toMatchObject({
      textRetentionDays: 30,
      activityRetentionDays: 30,
    });
  });

  it("asks only when something would be deleted", () => {
    expect(deletesMore(withTextDays(current, 30), current, 0)).toBe(true);
    expect(deletesMore(withTextDays(current, 90), current, 0)).toBe(false);
    expect(deletesMore(withActivityDays(current, 180), current, 0)).toBe(true);
    const smaller = { ...current, storageLimitGb: 2 };
    expect(deletesMore(smaller, current, 1_000_000_000)).toBe(false);
    expect(deletesMore(smaller, current, 3_000_000_000)).toBe(true);
  });

  it.each([
    [1, "1 day"],
    [7, "1 week"],
    [14, "2 weeks"],
    [30, "1 month"],
    [60, "60 days"],
    [365, "1 year"],
    [1_095, "3 years"],
  ])("%i days reads %s", (days, text) => {
    expect(formatDays(days)).toBe(text);
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 MB"],
    [94_208, "0.1 MB"],
    [282_000_000, "282 MB"],
    [4_100_000_000, "4.1 GB"],
    [10_000_000_000, "10 GB"],
  ])("%i is %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
