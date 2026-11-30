import { ExcludedApp, type AppsResponse } from "@timefold/contracts";
import { useEffect, useState } from "react";
import { identifyApp, namedApp } from "../app-identity";
import { AppTile } from "../components/AppTile";
import type { ApiClient } from "../create-api-client";
import { formatDuration } from "../format-duration";

interface AppPickerProps {
  api: ApiClient;
  /** Executable names not offered. */
  taken: readonly string[];
  onPick: (app: ExcludedApp) => void;
}

/** The apps you used lately, searchable. Any other can be typed as a file name. */
export function AppPicker({ api, taken, onPick }: AppPickerProps) {
  const [apps, setApps] = useState<AppsResponse["apps"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .fetchApps()
      .then((response) => {
        if (!cancelled) setApps(response.apps);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(String(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const isTaken = new Set(taken.map((exe) => exe.toLowerCase()));
  const words = filter.trim().toLowerCase();
  const options = (apps ?? [])
    .map(({ app, activeMs }) => ({ exe: app, label: identifyApp(namedApp(app)).name, activeMs }))
    .filter(({ exe, label }) => `${label} ${exe}`.toLowerCase().includes(words))
    // "Foo.exe" and "foo.EXE" are one app.
    .filter(({ exe }, index, all) => {
      const key = exe.toLowerCase();
      return !isTaken.has(key) && all.findIndex((app) => app.exe.toLowerCase() === key) === index;
    });
  const typed = ExcludedApp.safeParse({
    exe: filter.trim(),
    label: identifyApp(namedApp(filter.trim())).name,
  });
  const offerTyped =
    typed.success && !isTaken.has(words) && !options.some(({ exe }) => exe.toLowerCase() === words);

  return (
    <div>
      <input
        type="text"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        placeholder="Search apps, or type a file name like slack.exe"
        aria-label="Search apps"
        autoFocus
        maxLength={260}
        spellCheck={false}
        className="w-full rounded-control border border-border px-4 py-2.5 text-body outline-none placeholder:text-ink-muted focus:border-accent"
      />
      <ul className="mt-3 max-h-[300px] overflow-y-auto">
        {offerTyped && (
          <li>
            <Option
              app={typed.data}
              detail="Not used in the last 90 days"
              onPick={() => onPick(typed.data)}
            />
          </li>
        )}
        {options.map(({ exe, label, activeMs }) => (
          <li key={exe}>
            <Option
              app={{ exe, label }}
              detail={formatDuration(activeMs)}
              onPick={() => onPick({ exe, label })}
            />
          </li>
        ))}
      </ul>
      {error !== null ? (
        <p role="alert" className="mt-2 text-danger-ink">
          Could not load your apps: {error}
        </p>
      ) : apps === null ? (
        <p className="py-4 text-ink-muted">Loading…</p>
      ) : (
        options.length === 0 && !offerTyped && <p className="py-4 text-ink-muted">No such app.</p>
      )}
    </div>
  );
}

function Option({ app, detail, onPick }: { app: ExcludedApp; detail: string; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      className="flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-left hover:bg-page focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <AppTile app={namedApp(app.exe)} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{app.label}</span>
        <span className="block truncate text-meta text-ink-muted">{app.exe}</span>
      </span>
      <span className="shrink-0 text-meta text-ink-muted tabular-nums">{detail}</span>
    </button>
  );
}
