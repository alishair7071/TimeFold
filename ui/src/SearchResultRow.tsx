import type { SearchResult } from "@timefold/contracts";
import { identifyApp, namedApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { HighlightedText } from "./components/HighlightedText";
import { formatMoment } from "./local-time";

interface SearchResultRowProps {
  result: SearchResult;
  selected: boolean;
  now: number;
  onSelect: () => void;
}

export function SearchResultRow({ result, selected, now, onSelect }: SearchResultRowProps) {
  const { app, title, snippet, ts, matchCount, session } = result;
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={`flex w-full cursor-pointer gap-5 rounded-card border bg-surface px-5 py-4 text-left shadow-card focus-visible:outline-2 focus-visible:outline-accent ${
        selected
          ? "border-accent/40 ring-4 ring-accent-soft"
          : "border-border hover:border-accent/25"
      }`}
    >
      <AppTile app={namedApp(app)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2 text-body">
          <span className="truncate font-semibold">{identifyApp(namedApp(app)).name}</span>
          <span aria-hidden className="text-ink-muted">
            ·
          </span>
          <span className="shrink-0 text-ink-secondary">{formatMoment(ts, now)}</span>
        </span>
        <span className="mt-0.5 block truncate text-card-title">
          {title.text === "" ? "Untitled window" : <HighlightedText value={title} />}
        </span>
        {snippet !== null && (
          <span className="mt-1 line-clamp-2 text-body break-words text-ink-secondary">
            <HighlightedText value={snippet} />
          </span>
        )}
        <span className="mt-1.5 block text-meta text-ink-muted">
          {snippet === null && "Title match only · "}
          {matchCount} {matchCount === 1 ? "match" : "matches"}{" "}
          {session === null ? "while you were away" : "in this session"}
        </span>
      </span>
    </button>
  );
}
