import type { LoginItem } from "@timefold/contracts";
import { app } from "electron";

/** Started by Windows: into the tray, without a window in your face. */
export const HIDDEN_ARGUMENT = "--hidden";

/**
 * Whether Windows starts TimeFold when you sign in. Always read from Windows:
 * Task Manager and Windows' own settings can change it too.
 */
export function readLoginItem(): LoginItem {
  if (!app.isPackaged) return { available: false, enabled: false };
  // With the same arguments as below, or Windows' entry isn't recognised.
  const { openAtLogin, executableWillLaunchAtLogin } = app.getLoginItemSettings({
    args: [HIDDEN_ARGUMENT],
  });
  // The entry can be there and switched off in Task Manager.
  return { available: true, enabled: openAtLogin && executableWillLaunchAtLogin };
}

export function writeLoginItem(enabled: boolean): LoginItem {
  if (app.isPackaged) {
    // `enabled` undoes a Task Manager switch-off; openAtLogin alone leaves it.
    app.setLoginItemSettings({ openAtLogin: enabled, enabled, args: [HIDDEN_ARGUMENT] });
  }
  return readLoginItem();
}
