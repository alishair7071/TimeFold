import { useEffect, useMemo, useState } from "react";
import { AppIconCache } from "./app-icon-cache";
import { createApiClient } from "./create-api-client";
import { EventLogPage } from "./EventLogPage";
import { HomePage } from "./HomePage";
import { readBridge } from "./read-bridge";
import { SearchPage } from "./SearchPage";
import { Sidebar, type Page } from "./Sidebar";
import { TimelinePage } from "./TimelinePage";
import { AppIconContext } from "./use-app-icon";
import { usePolling } from "./use-polling";

/** The sidebar's "is it recording?" card. Cheap endpoint, so it can stay lively. */
const STATUS_POLL_MS = 2_000;

/**
 * The page lives in the URL hash (#timeline), so a reload keeps you where you
 * were. No router library: four pages don't need one.
 */
function pageFromHash(): Page {
  switch (window.location.hash) {
    case "#timeline":
      return "timeline";
    case "#search":
      return "search";
    case "#event-log":
      return "event-log";
    default:
      return "home";
  }
}

export function App() {
  const bridge = useMemo(() => readBridge(), []);
  const api = useMemo(() => createApiClient(bridge), [bridge]);
  const icons = useMemo(() => new AppIconCache(api), [api]);
  const [page, setPage] = useState<Page>(pageFromHash);
  // The moment the Timeline opens at. Another key mounts a fresh Timeline.
  const [target, setTarget] = useState<{ key: number; ts: number | null }>({ key: 0, ts: null });
  // Kept here, so it is still there when you come back from the Timeline.
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(0);
  const status = usePolling(
    useMemo(() => () => api.fetchStatus(), [api]),
    STATUS_POLL_MS,
  );

  const navigate = (next: Page): void => {
    window.location.hash = next === "home" ? "" : next;
    setPage(next);
  };

  // The global shortcut: Search, ready to type over. Absent in a plain browser.
  useEffect(
    () =>
      bridge.onOpenSearch?.(() => {
        window.location.hash = "search";
        setPage("search");
        setSearchFocus((token) => token + 1);
      }),
    [bridge],
  );

  // Escape hides the window, unless something open on the page used it first.
  useEffect(() => {
    const { hideWindow } = bridge;
    if (hideWindow === undefined) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented) hideWindow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bridge]);

  return (
    <AppIconContext value={icons}>
      <div className="min-h-screen">
        <Sidebar
          page={page}
          onNavigate={(next) => {
            // From the menu the Timeline opens at now, not at a moment searched earlier.
            if (next === "timeline") setTarget(({ key }) => ({ key: key + 1, ts: null }));
            navigate(next);
          }}
          status={status}
          hotkey={bridge.hotkey}
        />
        <main className="ml-sidebar px-9 py-8">
          {page === "home" && (
            <HomePage
              api={api}
              hotkey={bridge.hotkey}
              onSearch={(words) => {
                setQuery(words);
                navigate("search");
              }}
            />
          )}
          {page === "timeline" && (
            <TimelinePage key={target.key} api={api} bridge={bridge} openAt={target.ts} />
          )}
          {page === "search" && (
            <SearchPage
              api={api}
              query={query}
              onQueryChange={setQuery}
              focusToken={searchFocus}
              onShowInTimeline={(ts) => {
                setTarget(({ key }) => ({ key: key + 1, ts }));
                navigate("timeline");
              }}
            />
          )}
          {page === "event-log" && <EventLogPage api={api} />}
        </main>
      </div>
    </AppIconContext>
  );
}
