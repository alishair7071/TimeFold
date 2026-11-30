import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, Settings } from "@timefold/contracts";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WriteTurn } from "../src/maintenance/write-turn.js";
import { captureConfig, SettingsService } from "../src/settings-service.js";
import { StoreWriter } from "../src/store-writer.js";

const logger = pino({ level: "silent" });
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "timefold-settings-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function memoryStore(document: string | null = null, active = false) {
  let saved = document === null ? null : { document, revision: 4 };
  return {
    settings: () => saved,
    hasActivity: () => active,
    saveSettings(next: string, expected: number) {
      if ((saved?.revision ?? 0) !== expected) return null;
      saved = { document: next, revision: expected + 1 };
      return saved.revision;
    },
  };
}
async function load(store: ReturnType<typeof memoryStore>): Promise<SettingsService> {
  const service = new SettingsService(store, new StoreWriter(new WriteTurn(), logger), logger);
  await service.load(dir);
  return service;
}

describe("SettingsService", () => {
  it("starts with the defaults, and saves them", async () => {
    const store = memoryStore();
    const service = await load(store);
    expect(service.document).toEqual({ settings: DEFAULT_SETTINGS, revision: 1 });
    expect(store.settings()?.revision).toBe(1);
  });

  it("takes a database with history as already set up", async () => {
    const service = await load(memoryStore(null, true));
    expect(service.current?.onboardingComplete).toBe(true);
  });

  it("takes over the old pause file once", async () => {
    const file = join(dir, "text-reading-paused");
    writeFileSync(file, "");
    const service = await load(memoryStore());
    expect(service.current?.textReadingEnabled).toBe(false);
    expect(existsSync(file)).toBe(false);
  });

  it("gives a field added later its default, and keeps the rest", async () => {
    const older: Partial<Settings> = { ...DEFAULT_SETTINGS, storageLimitGb: 3 };
    delete older.pauseOnLock;
    const service = await load(memoryStore(JSON.stringify(older)));
    expect(service.current).toEqual({ ...DEFAULT_SETTINGS, storageLimitGb: 3 });
  });

  it.each([
    ["not JSON", "{"],
    ["an unknown field", JSON.stringify({ ...DEFAULT_SETTINGS, surprise: 1 })],
    ["an invalid field", JSON.stringify({ ...DEFAULT_SETTINGS, excludedApps: "none" })],
  ])("never falls back to the defaults: %s", async (_name, document) => {
    const service = await load(memoryStore(document));
    expect(service.current).toBeNull();
    expect(service.error).not.toBeNull();
    const heard: boolean[] = [];
    service.onChange((_settings, previous) => heard.push(previous === null));
    await service.reset();
    expect(service.error).toBeNull();
    expect(service.current).toEqual(DEFAULT_SETTINGS);
    expect(heard).toEqual([true]);
  });

  it("refuses a change made on top of an older revision", async () => {
    const service = await load(memoryStore());
    const changed = { ...DEFAULT_SETTINGS, storageLimitGb: 5 };
    expect(await service.update(changed, 1)).toEqual({ settings: changed, revision: 2 });
    expect(await service.update(DEFAULT_SETTINGS, 1)).toBeNull();
    expect(service.current).toEqual(changed);
  });

  it("always excludes the password managers", () => {
    const config = captureConfig(
      { ...DEFAULT_SETTINGS, excludedApps: [{ exe: "Slack.exe", label: "Slack" }] },
      5,
    );
    expect(config.excluded_apps).toContain("keepassxc.exe");
    expect(config.excluded_apps).toContain("slack.exe");
  });
});

describe("the settings contract", () => {
  it.each([
    { ...DEFAULT_SETTINGS, textRetentionDays: 400 },
    { ...DEFAULT_SETTINGS, unknown: 1 },
    { ...DEFAULT_SETTINGS, hotkey: "T" },
    { ...DEFAULT_SETTINGS, hotkey: "Shift+T" },
    { ...DEFAULT_SETTINGS, hotkey: "Alt+Ctrl+T" },
    { ...DEFAULT_SETTINGS, excludedApps: [{ exe: "C:\\a.exe", label: "A" }] },
    {
      ...DEFAULT_SETTINGS,
      excludedApps: [
        { exe: "a.exe", label: "A" },
        { exe: "A.EXE", label: "A" },
      ],
    },
  ])("rejects %j", (settings) => {
    expect(Settings.safeParse(settings).success).toBe(false);
  });

  it.each(["Ctrl+Alt+T", "Ctrl+Shift+F12", "Alt+Space", "Ctrl+Alt+Shift+PageUp"])(
    "accepts the hotkey %s",
    (hotkey) => {
      expect(Settings.safeParse({ ...DEFAULT_SETTINGS, hotkey }).success).toBe(true);
    },
  );
});
