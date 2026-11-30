import {
  DEFAULT_HOTKEY,
  type Hotkey,
  type HotkeyChange,
  type HotkeyStatus,
} from "@timefold/contracts";
import { globalShortcut } from "electron";
import type { ShellLogger } from "./shell-logger";

/**
 * The global shortcut that opens Search.
 *
 * Windows refuses a combination only if another program registered it globally.
 * A combination an app uses inside its own window (VS Code's Ctrl+Shift+P) is
 * never refused: TimeFold simply gets it first, and the app no longer does. The
 * UI warns about the common ones.
 *
 * (On keyboard layouts with an AltGr key, Windows reports AltGr as Ctrl+Alt, so
 * AltGr+T triggers Ctrl+Alt+T too.)
 */
export class GlobalHotkey {
  readonly #onPress: () => void;
  readonly #log: ShellLogger;
  #status: HotkeyStatus = { hotkey: DEFAULT_HOTKEY, registered: false };

  constructor(onPress: () => void, log: ShellLogger) {
    this.#onPress = onPress;
    this.#log = log;
  }

  get status(): HotkeyStatus {
    return this.#status;
  }

  /** At startup: the saved hotkey, whether Windows accepts it or not. */
  start(hotkey: Hotkey): void {
    this.#status = { hotkey, registered: this.#register(hotkey) };
  }

  /** A new hotkey. The old one goes on working unless the new one was accepted. */
  change(hotkey: Hotkey): HotkeyChange {
    const { hotkey: old, registered } = this.#status;
    if (hotkey === old && registered) return { result: "registered" };
    if (!this.#register(hotkey)) return { result: "in-use" };
    if (registered && hotkey !== old) globalShortcut.unregister(old);
    this.#status = { hotkey, registered: true };
    return { result: "registered" };
  }

  stop(): void {
    globalShortcut.unregisterAll();
  }

  /**
   * register() doesn't throw when another app owns the keys; it returns false.
   * Contract hotkeys are spelled the way Electron's accelerators are.
   */
  #register(hotkey: Hotkey): boolean {
    const registered = globalShortcut.register(hotkey, this.#onPress);
    if (registered) this.#log.info("global shortcut registered", { hotkey });
    else this.#log.warn("global shortcut is taken by another app", { hotkey });
    return registered;
  }
}
