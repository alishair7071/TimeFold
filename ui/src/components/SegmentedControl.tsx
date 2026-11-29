interface SegmentedControlProps<T extends string> {
  /** `disabledReason` disables the option and says why on hover or focus. */
  options: readonly { value: T; label: string; disabledReason?: string }[];
  value: NoInfer<T>;
  onChange: (value: T) => void;
  /** Names the group for screen readers, e.g. "Range". */
  label: string;
}

/** Two or three mutually exclusive choices (Today / Week). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-control bg-border/60 p-1"
    >
      {options.map((option) => {
        const selected = option.value === value;
        const disabled = option.disabledReason !== undefined;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            // Not `disabled`: that would make the reason unreachable by keyboard.
            aria-disabled={disabled}
            aria-label={disabled ? `${option.label}, ${option.disabledReason ?? ""}` : undefined}
            onClick={() => {
              if (!disabled) onChange(option.value);
            }}
            className={`group relative rounded-[8px] px-4 py-1.5 text-body transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
              selected
                ? "bg-surface font-semibold text-ink shadow-card"
                : disabled
                  ? "cursor-not-allowed font-medium text-ink-muted"
                  : "font-medium text-ink-secondary hover:text-ink"
            }`}
          >
            {option.label}
            {disabled && (
              <span
                role="tooltip"
                className="pointer-events-none absolute top-full left-1/2 z-10 mt-2 hidden -translate-x-1/2 rounded-[8px] bg-ink px-2.5 py-1.5 text-meta whitespace-nowrap text-white group-hover:block group-focus-visible:block"
              >
                {option.disabledReason}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
