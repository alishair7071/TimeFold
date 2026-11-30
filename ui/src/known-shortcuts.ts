import type { Hotkey } from "@timefold/contracts";

/**
 * Shortcuts other programs use inside their own windows. Windows lets any program
 * take these as a global hotkey, and then the other program never gets them, so
 * the UI warns first. Only common ones: there is no way to ask an app.
 */
const USED_BY: Record<string, string> = {
  "Ctrl+Shift+P": "VS Code uses it for the Command Palette",
  "Ctrl+Shift+Space": "VS Code uses it for parameter hints",
  "Ctrl+Space": "VS Code uses it for suggestions",
  "Ctrl+Shift+F": "VS Code uses it to search all files",
  "Ctrl+Shift+E": "VS Code uses it for the Explorer",
  "Ctrl+Shift+G": "VS Code uses it for source control",
  "Ctrl+Shift+D": "VS Code uses it for Run and Debug",
  "Ctrl+Shift+X": "VS Code uses it for extensions",
  "Ctrl+Shift+K": "VS Code uses it to delete a line",
  "Ctrl+Shift+L": "VS Code uses it to select all matches",
  "Ctrl+Shift+M": "VS Code uses it for problems",
  "Ctrl+Shift+O": "VS Code uses it to go to a symbol",
  "Ctrl+Shift+U": "VS Code uses it for output",
  "Ctrl+Shift+T": "VS Code and browsers use it to reopen a tab",
  "Ctrl+Shift+N": "VS Code and Chrome use it for a new window",
  "Ctrl+Shift+I": "VS Code formats and browsers open their tools with it",
  "Ctrl+Alt+Up": "VS Code uses it to add a cursor",
  "Ctrl+Alt+Down": "VS Code uses it to add a cursor",
  "Ctrl+Alt+Left": "VS Code uses it to move an editor",
  "Ctrl+Alt+Right": "VS Code uses it to move an editor",
  "Alt+Up": "VS Code uses it to move a line",
  "Alt+Down": "VS Code uses it to move a line",
  "Alt+Left": "browsers use it to go back",
  "Alt+Right": "browsers use it to go forward",
  "Alt+Space": "Windows uses it for the window menu",
  "Alt+F4": "Windows uses it to close a window",
  "Ctrl+Alt+Shift+F": "VS Code uses it to search the Marketplace",
};

/** Why this hotkey would be missed somewhere else, or null if nothing is known. */
export function knownUse(hotkey: Hotkey): string | null {
  const known = USED_BY[hotkey];
  if (known !== undefined) return known;
  // Copy, paste, save, find, close...: whatever the letter, most apps use it.
  if (/^Ctrl\+[A-Z0-9]$/.test(hotkey)) return "most apps use Ctrl with a letter or number";
  if (/^Alt\+[A-Z]$/.test(hotkey)) return "apps use Alt with a letter to open menus";
  return null;
}
