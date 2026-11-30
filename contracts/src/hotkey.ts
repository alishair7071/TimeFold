import { z } from "zod";

/**
 * "Ctrl+Alt+T": modifiers in this order, then one key. Needs Ctrl or Alt, or
 * the hotkey would swallow ordinary typing everywhere. The Windows key is left
 * out: Windows keeps most of those for itself.
 */
export const Hotkey = z
  .string()
  .regex(
    /^(Ctrl\+(Alt\+)?|Alt\+)(Shift\+)?([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert)$/,
    'expected something like "Ctrl+Alt+T"',
  );
export type Hotkey = z.infer<typeof Hotkey>;

export const DEFAULT_HOTKEY: Hotkey = "Ctrl+Alt+T";
