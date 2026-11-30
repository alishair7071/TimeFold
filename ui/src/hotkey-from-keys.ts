import { Hotkey } from "@timefold/contracts";

/** The parts of a KeyboardEvent that matter. */
export interface PressedKeys {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  /** The physical key, e.g. "KeyT": with Shift held, `key` would be another character. */
  code: string;
}

const NAMED: Record<string, string> = {
  Space: "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
};

/** The hotkey these keys make, or null if they don't make a valid one (yet). */
export function hotkeyFromKeys(keys: PressedKeys): Hotkey | null {
  if (keys.metaKey) return null;
  const key = keyName(keys.code);
  return key === null ? null : toHotkey(keys.ctrlKey, keys.altKey, keys.shiftKey, key);
}

/** Null without Ctrl or Alt: it would swallow ordinary typing. */
export function toHotkey(ctrl: boolean, alt: boolean, shift: boolean, key: string): Hotkey | null {
  const parts = [...(ctrl ? ["Ctrl"] : []), ...(alt ? ["Alt"] : []), ...(shift ? ["Shift"] : [])];
  const parsed = Hotkey.safeParse([...parts, key].join("+"));
  return parsed.success ? parsed.data : null;
}

/** Every key a hotkey can end in. */
export const HOTKEY_KEYS: readonly string[] = [
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"),
  ...Array.from({ length: 12 }, (_, i) => `F${String(i + 1)}`),
  ...Object.values(NAMED),
];

function keyName(code: string): string | null {
  const match = /^(?:Key([A-Z])|Digit([0-9])|(F[0-9]{1,2}))$/.exec(code);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? NAMED[code] ?? null;
}
