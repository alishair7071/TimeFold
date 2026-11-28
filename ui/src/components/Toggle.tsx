interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Read by screen readers; the visible label lives next to the toggle. */
  label: string;
}

/** A 44×26 on/off switch. (Settings page, a later phase.) */
export function Toggle({ checked, onChange, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[26px] w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        checked ? "bg-accent" : "bg-toggle-off"
      }`}
    >
      <span
        className={`absolute top-[3px] left-[3px] size-5 rounded-full bg-white shadow-card transition-transform ${
          checked ? "translate-x-[18px]" : ""
        }`}
      />
    </button>
  );
}
