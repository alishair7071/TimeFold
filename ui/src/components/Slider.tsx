import { useId } from "react";

interface SliderProps {
  label: string;
  /** The choices, smallest first. */
  steps: readonly number[];
  value: number;
  format: (value: number) => string;
  /** While dragging. */
  onChange: (value: number) => void;
  /** When let go, or after a key: the moment to act on it. */
  onCommit: (value: number) => void;
}

/** A slider over a few fixed choices, with the value in a pill and the ends labelled. */
export function Slider({ label, steps, value, format, onChange, onCommit }: SliderProps) {
  const id = useId();
  // A value between the steps (set elsewhere) sits at the next one below.
  const index = Math.max(
    0,
    steps.findLastIndex((step) => step <= value),
  );
  const at = (position: string): number => steps[Number(position)] ?? value;
  const share = steps.length > 1 ? (index / (steps.length - 1)) * 100 : 0;
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className="text-[15px] font-medium">
          {label}
        </label>
        <span className="rounded-[9px] bg-accent-soft px-2.5 py-1 text-body font-bold text-accent-ink">
          {format(value)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={steps.length - 1}
        step={1}
        value={index}
        aria-valuetext={format(value)}
        onChange={(event) => onChange(at(event.target.value))}
        onPointerUp={(event) => onCommit(at(event.currentTarget.value))}
        onKeyUp={(event) => onCommit(at(event.currentTarget.value))}
        className="slider mt-3 w-full"
        style={{
          background: `linear-gradient(to right, var(--color-accent) ${String(share)}%, var(--color-border) ${String(share)}%)`,
        }}
      />
      <div className="mt-1.5 flex justify-between text-meta text-ink-muted" aria-hidden>
        <span>{format(steps[0] ?? value)}</span>
        <span>{format(steps.at(-1) ?? value)}</span>
      </div>
    </div>
  );
}
