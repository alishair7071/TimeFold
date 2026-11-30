import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  BUILT_IN_EXCLUSIONS,
  DEFAULT_SETTINGS,
  Settings,
  type ConfigControl,
  type SettingsDocument,
} from "@timefold/contracts";
import type { EventStore } from "@timefold/storage";
import type { Logger } from "pino";
import { z } from "zod";
import type { StoreWriter } from "./store-writer.js";

/** How phase 4 remembered "pause reading text". */
const OLD_PAUSE_FILE = "text-reading-paused";

type Listener = (settings: Settings, previous: Settings | null) => void;

/**
 * The settings: read once at startup, kept in memory, written on change.
 *
 * Settings that can't be read are an error, never the defaults: the defaults
 * exclude no apps, so falling back to them would quietly record what you asked
 * not to. Until they are fixed or reset, nothing is recorded.
 */
export class SettingsService {
  readonly #store: Pick<EventStore, "settings" | "saveSettings" | "hasActivity">;
  readonly #writer: StoreWriter;
  readonly #log: Logger;
  readonly #listeners: Listener[] = [];
  #settings: Settings | null = null;
  #revision = 0;
  #error: string | null = null;

  constructor(
    store: Pick<EventStore, "settings" | "saveSettings" | "hasActivity">,
    writer: StoreWriter,
    logger: Logger,
  ) {
    this.#store = store;
    this.#writer = writer;
    this.#log = logger.child({ module: "settings" });
  }

  get error(): string | null {
    return this.#error;
  }

  get current(): Settings | null {
    return this.#settings;
  }

  get document(): SettingsDocument | null {
    return this.#settings === null ? null : { settings: this.#settings, revision: this.#revision };
  }

  onChange(listener: Listener): void {
    this.#listeners.push(listener);
  }

  async load(dataDir: string): Promise<void> {
    const stored = this.#store.settings();
    if (stored === null) {
      await this.#firstSettings(dataDir);
      return;
    }
    this.#revision = stored.revision;
    const parsed = parseDocument(stored.document);
    if (typeof parsed === "string") {
      this.#error = parsed;
      this.#log.error({ reason: parsed }, "saved settings can't be read; not recording");
      return;
    }
    this.#settings = parsed;
  }

  /** The new document, or null if `expectedRevision` isn't the current one. */
  async update(settings: Settings, expectedRevision: number): Promise<SettingsDocument | null> {
    const saved = await this.#writer.run(() =>
      this.#store.saveSettings(JSON.stringify(settings), expectedRevision),
    );
    if (saved === null) return null;
    const previous = this.#settings;
    this.#settings = settings;
    this.#revision = saved;
    this.#error = null;
    for (const listener of this.#listeners) listener(settings, previous);
    return { settings, revision: saved };
  }

  /** Replaces settings that can't be read. Your exclusions are lost, and the UI says so. */
  async reset(): Promise<SettingsDocument | null> {
    return this.update(
      { ...DEFAULT_SETTINGS, onboardingComplete: this.#store.hasActivity() },
      this.#revision,
    );
  }

  async #firstSettings(dataDir: string): Promise<void> {
    const oldPauseFile = join(dataDir, OLD_PAUSE_FILE);
    await this.update(
      {
        ...DEFAULT_SETTINGS,
        textReadingEnabled: !existsSync(oldPauseFile),
        // Somebody with history was recording before there was an onboarding.
        onboardingComplete: this.#store.hasActivity(),
      },
      0,
    );
    // Only now that the setting is saved.
    rmSync(oldPauseFile, { force: true });
  }
}

/** What capture needs to know of the settings. */
export function captureConfig(settings: Settings, ts: number): ConfigControl {
  return {
    v: 1,
    type: "config",
    ts,
    excluded_apps: excludedExes(settings),
    text_reading: settings.textReadingEnabled,
    pause_on_lock: settings.pauseOnLock,
  };
}

/** The built-in ones too, in lower case. */
export function excludedExes(settings: Settings): string[] {
  return [...BUILT_IN_EXCLUSIONS, ...settings.excludedApps].map(({ exe }) => exe.toLowerCase());
}

/** The settings, or why they can't be read. */
function parseDocument(document: string): Settings | string {
  let raw: unknown;
  try {
    raw = JSON.parse(document);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  // A field added since it was saved gets its default. Anything else must be valid.
  const parsed = Settings.safeParse(
    typeof raw === "object" && raw !== null ? { ...DEFAULT_SETTINGS, ...raw } : raw,
  );
  return parsed.success ? parsed.data : z.prettifyError(parsed.error);
}
