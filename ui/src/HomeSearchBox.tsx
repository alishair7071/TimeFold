import type { HotkeyStatus } from "@timefold/contracts";
import { Search } from "lucide-react";
import { useState } from "react";

interface HomeSearchBoxProps {
  hotkey: HotkeyStatus | undefined;
  onSearch: (query: string) => void;
}

/** Home's search box: typing and Enter opens Search with the words. */
export function HomeSearchBox({ hotkey, onSearch }: HomeSearchBoxProps) {
  const [query, setQuery] = useState("");
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(query);
      }}
      className="flex w-[420px] items-center gap-3 rounded-[14px] border border-border bg-surface px-4 py-2.5 shadow-card focus-within:border-accent"
    >
      <Search size={18} strokeWidth={2} aria-hidden className="shrink-0 text-ink-muted" />
      <input
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search everything you've seen"
        aria-label="Search everything you've seen"
        maxLength={200}
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-ink-muted"
      />
      {/* Shown only when the shortcut works; the sidebar warns when it doesn't. */}
      {hotkey?.registered === true && (
        <kbd className="shrink-0 rounded-[7px] border border-border bg-page px-2 py-0.5 font-sans text-meta font-semibold text-ink-secondary">
          {hotkey.hotkey.replaceAll("+", " ")}
        </kbd>
      )}
    </form>
  );
}
