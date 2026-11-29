import type { HotkeyStatus } from "@timefold/contracts";
import { globalShortcut } from "electron";
import type { ShellLogger } from "./shell-logger";

/**
 * Not Ctrl+Shift+Space: that is VS Code's parameter hints. (On layouts with an
 * AltGr key, Windows reports AltGr as Ctrl+Alt, so AltGr+T triggers this too.)
 * Configurable in phase 6.
 */
const ACCELERATOR = "Control+Alt+T";
const LABEL = "Ctrl Alt T";

/**
 * Registers the global shortcut. register() doesn't throw when another app owns
 * the keys; it returns false, and the shortcut would just silently do nothing.
 * The status goes to the UI, which shows a warning.
 */
export function registerGlobalHotkey(onPress: () => void, log: ShellLogger): HotkeyStatus {
  const registered = globalShortcut.register(ACCELERATOR, onPress);
  if (registered) log.info("global shortcut registered", { accelerator: ACCELERATOR });
  else log.warn("global shortcut is taken by another app", { accelerator: ACCELERATOR });
  return { label: LABEL, registered };
}

export function unregisterGlobalHotkeys(): void {
  globalShortcut.unregisterAll();
}
