import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const CHOICES: readonly { label: string; ms: number | null }[] = [
  { label: "For 15 minutes", ms: 15 * MINUTE },
  { label: "For 1 hour", ms: HOUR },
  { label: "Until resumed", ms: null },
];

const BUTTON =
  "border-success-border bg-surface text-success-ink hover:bg-success-soft focus-visible:outline-2 focus-visible:outline-accent";

/** "Pause for 1 hour", with the other lengths in a menu next to it. */
export function PauseMenu({ onPause }: { onPause: (durationMs: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && !(box.current?.contains(event.target) ?? false)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      // Used here, so it doesn't hide the window as well.
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [open]);

  return (
    <div ref={box} className="relative mt-3 flex">
      <button
        type="button"
        onClick={() => onPause(HOUR)}
        className={`flex-1 rounded-l-control border px-3 py-2 text-body font-bold ${BUTTON}`}
      >
        Pause for 1 hour
      </button>
      <button
        type="button"
        aria-label="Pause for another length of time"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`-ml-px rounded-r-control border px-2 ${BUTTON}`}
      >
        <ChevronDown size={16} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Pause"
          className="absolute right-0 bottom-full z-20 mb-2 w-full rounded-control border border-border bg-surface p-1.5 shadow-card"
        >
          {CHOICES.map(({ label, ms }) => (
            <button
              key={label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPause(ms);
              }}
              className="block w-full rounded-[8px] px-3 py-2 text-left text-body font-medium text-ink hover:bg-page focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
