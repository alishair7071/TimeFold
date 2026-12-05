import type { SearchResult } from "@timefold/contracts";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { identifyApp, namedApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { Card } from "./components/Card";
import type { ApiClient } from "./create-api-client";
import { addDays, localMidnight } from "./local-time";
import { SearchField } from "./SearchField";
import { SearchPreview } from "./SearchPreview";
import { SearchResultRow } from "./SearchResultRow";
import { SegmentedControl } from "./components/SegmentedControl";
import { TimeSearch } from "./TimeSearch";
import { useNow } from "./use-now";
import { useSearch } from "./use-search";

const NOW_TICK_MS = 60_000;
const MAX_APP_CHIPS = 6;

const TABS = [
  { value: "text", label: "By text" },
  { value: "time", label: "By time" },
] as const;
type Tab = (typeof TABS)[number]["value"];

const TIMES = [
  { value: "any", label: "Any time" },
  { value: "today", label: "Today" },
  { value: "week", label: "Last 7 days" },
] as const;
type Time = (typeof TIMES)[number]["value"];

interface SearchPageProps {
  api: ApiClient;
  query: string;
  onQueryChange: (query: string) => void;
  /** Changes whenever the field should take the focus, with its text selected. */
  focusToken: number;
  onShowInTimeline: (ts: number) => void;
  /** Opens one session's own page. */
  onOpenSession: (id: number) => void;
}

/**
 * Find any moment two ways: by the words that were on screen or in a window
 * title, or by the time itself — an instant, or the minutes between two times.
 */
export function SearchPage({
  api,
  query,
  onQueryChange,
  focusToken,
  onShowInTimeline,
  onOpenSession,
}: SearchPageProps) {
  const now = useNow(NOW_TICK_MS);
  const [tab, setTab] = useState<Tab>("text");

  const field = useRef<HTMLInputElement>(null);
  // The global shortcut opens Search to type in, so it always means the words
  // tab. Switched during the render that the new token arrives in, so the field
  // exists by the time the effect below reaches for it.
  const [focusSeen, setFocusSeen] = useState(focusToken);
  if (focusSeen !== focusToken) {
    setFocusSeen(focusToken);
    setTab("text");
  }
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [focusToken]);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-title">Search</h1>
          <p className="mt-1.5 text-[15px] text-ink-secondary">
            {tab === "text"
              ? "Any words you saw on screen or in a window title"
              : "Any moment, down to the second — or everything between two times"}
          </p>
        </div>
        <SegmentedControl label="Search by" options={TABS} value={tab} onChange={setTab} />
      </header>

      {tab === "time" ? (
        <div className="mt-6">
          <TimeSearch
            api={api}
            now={now}
            onOpenSession={onOpenSession}
            onShowInTimeline={onShowInTimeline}
          />
        </div>
      ) : (
        <TextSearch
          api={api}
          query={query}
          onQueryChange={onQueryChange}
          field={field}
          now={now}
          onShowInTimeline={onShowInTimeline}
          onOpenSession={onOpenSession}
        />
      )}
    </>
  );
}

interface TextSearchProps {
  api: ApiClient;
  query: string;
  onQueryChange: (query: string) => void;
  field: RefObject<HTMLInputElement | null>;
  now: number;
  onShowInTimeline: (ts: number) => void;
  onOpenSession: (id: number) => void;
}

/** The words tab: what was on screen, with the moment it was read. */
function TextSearch({
  api,
  query,
  onQueryChange,
  field,
  now,
  onShowInTimeline,
  onOpenSession,
}: TextSearchProps) {
  const [time, setTime] = useState<Time>("any");
  const [app, setApp] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Days are the UI's business: core gets an instant.
  const today = localMidnight(now);
  const from = time === "any" ? undefined : time === "today" ? today : addDays(today, -6);
  const browsing = query.trim() === "";
  const search = useSearch(api, { q: query, from, app: app ?? undefined });
  const chips = useAppChips(search.results, app);

  const { results } = search;
  // The best result until you pick one, and again when yours is gone.
  const selected =
    results?.find(({ focusEventId }) => focusEventId === selectedId) ?? results?.[0] ?? null;

  return (
    <>
      <div className="mt-5">
        <SearchField ref={field} value={query} onChange={onQueryChange} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <div role="group" aria-label="Time" className="flex flex-wrap gap-2.5">
          {TIMES.map(({ value, label }) => (
            <Chip key={value} active={time === value} onClick={() => setTime(value)}>
              {label}
            </Chip>
          ))}
        </div>
        {chips.length > 0 && (
          <>
            <span aria-hidden className="h-6 w-px bg-border" />
            <div role="group" aria-label="App" className="flex flex-wrap gap-2.5">
              {chips.map((chip) => (
                <Chip
                  key={chip}
                  active={app === chip}
                  soft
                  onClick={() => setApp(app === chip ? null : chip)}
                >
                  <AppTile app={namedApp(chip)} size="sm" />
                  {identifyApp(namedApp(chip)).name}
                </Chip>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="mt-6" aria-busy={search.busy}>
        {search.error !== null ? (
          <p
            role="alert"
            className="rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
          >
            Could not search: {search.error.message}
          </p>
        ) : results === null ? (
          <p className="py-10 text-body text-ink-muted">Searching…</p>
        ) : results.length === 0 ? (
          <Notice title={browsing ? "Nothing recorded yet" : "Nothing found"}>
            {browsing ? "No moments" : "No text or window title with these words"}
            {time !== "any" || app !== null ? ", with the filters above" : ""}. Text is read after
            five seconds on a page, so a quick look isn&apos;t searchable.
          </Notice>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-5">
            <div>
              <p className="mb-3 text-body text-ink-secondary" role="status">
                <span className="font-bold text-ink">
                  {results.length}
                  {search.hasMore ? "+" : ""} {browsing ? "newest " : ""}
                  {results.length === 1 ? "moment" : "moments"}
                </span>
                {browsing && " · everything you've seen, newest first"}
                {search.ignoredTerms.length > 0 &&
                  ` · too short to search: ${search.ignoredTerms.join(", ")}`}
                {search.capped && !browsing && " · so many matches that these are the newest"}
              </p>
              <ol className="flex flex-col gap-3">
                {results.map((result) => (
                  <li key={result.focusEventId}>
                    <SearchResultRow
                      result={result}
                      now={now}
                      selected={result === selected}
                      onSelect={() => setSelectedId(result.focusEventId)}
                    />
                  </li>
                ))}
              </ol>
              {search.hasMore && (
                <button
                  type="button"
                  onClick={search.loadMore}
                  disabled={search.busy}
                  className="mt-4 rounded-control border border-border bg-surface px-4 py-2.5 text-body font-semibold hover:bg-page focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                >
                  Show more
                </button>
              )}
            </div>
            {selected !== null && (
              <SearchPreview
                api={api}
                result={selected}
                query={query}
                onShowInTimeline={onShowInTimeline}
                onOpenSession={onOpenSession}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * The apps found, most results first. While one is picked, the others stay as
 * they were: filtered results would leave only it.
 */
function useAppChips(results: SearchResult[] | null, picked: string | null): string[] {
  const [chips, setChips] = useState<string[]>([]);
  const [seen, setSeen] = useState<SearchResult[] | null>(null);
  if (results !== seen) {
    setSeen(results);
    if (picked === null) setChips(results === null ? [] : appsIn(results));
  }
  return picked === null || chips.includes(picked) ? chips : [picked, ...chips];
}

function appsIn(results: readonly SearchResult[]): string[] {
  const counts = new Map<string, number>();
  for (const { app } of results) if (app !== null) counts.set(app, (counts.get(app) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_APP_CHIPS)
    .map(([app]) => app);
}

function Chip({
  active,
  soft = false,
  onClick,
  children,
}: {
  active: boolean;
  /** App chips light up softly; the time chips invert. */
  soft?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const on = soft
    ? "border-accent/40 bg-accent-soft text-accent-ink"
    : "border-ink bg-ink text-white";
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`flex items-center gap-2 rounded-full border px-4 py-1.5 text-body font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        active ? on : "border-border bg-surface text-ink-secondary hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="px-8 py-12 text-center">
      <h2 className="text-card-title">{title}</h2>
      <p className="mx-auto mt-2 max-w-[460px] text-body text-ink-secondary">{children}</p>
    </Card>
  );
}
