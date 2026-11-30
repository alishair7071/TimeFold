import type { Hotkey } from "@timefold/contracts";

/** A hotkey as keys: Ctrl, Alt, T. */
export function Keycaps({ hotkey }: { hotkey: Hotkey }) {
  return (
    <span className="flex gap-1.5" aria-label={hotkey.replaceAll("+", " ")}>
      {hotkey.split("+").map((key) => (
        <kbd
          key={key}
          className="rounded-[8px] border border-border border-b-2 bg-page px-2.5 py-1 font-sans text-meta font-bold"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
