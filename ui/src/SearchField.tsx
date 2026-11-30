import { Search, X } from "lucide-react";
import type { Ref } from "react";

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  ref?: Ref<HTMLInputElement>;
}

/** The large search input of the Search page. */
export function SearchField({ value, onChange, ref }: SearchFieldProps) {
  return (
    <div className="flex items-center gap-4 rounded-[14px] border-2 border-border bg-surface px-5 py-3.5 focus-within:border-accent focus-within:shadow-[0_0_0_4px_var(--color-accent-soft)]">
      <Search size={18} strokeWidth={2} aria-hidden className="shrink-0 text-accent" />
      <input
        ref={ref}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search everything you've seen"
        aria-label="Search everything you've seen"
        maxLength={200}
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-[18px] font-medium outline-none placeholder:text-ink-muted"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="grid size-7 shrink-0 place-items-center rounded-full bg-page text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X size={16} strokeWidth={2} aria-hidden />
        </button>
      )}
    </div>
  );
}
