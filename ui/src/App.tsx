import { useEffect, useMemo, useState } from "react";
import { AppIconCache } from "./app-icon-cache";
import { createApiClient } from "./create-api-client";
import { EventLogPage } from "./EventLogPage";
import { HomePage } from "./HomePage";
import { readBridge } from "./read-bridge";
import { SearchPage } from "./SearchPage";
import { SessionPage } from "./SessionPage";
import { SettingsPage } from "./settings/SettingsPage";
import { Sidebar, type Page } from "./Sidebar";
import { TimelinePage } from "./TimelinePage";
import { AppIconContext } from "./use-app-icon";
import { usePolling, useRefreshablePolling, type PollState } from "./use-polling";
import { useSettings } from "./use-settings";

/** The sidebar's "is it recording?" card. Cheap endpoint, so it can stay lively. */
const STATUS_POLL_MS = 2_000;
const STORAGE_POLL_MS = 5_000;

interface Route {
  page: Page;
  /** The session to show, on #session/<id> only. */
  sessionId: number | null;
}

/**
 * The page lives in the URL hash (#timeline, #session/42), so a reload keeps
 * you where you were. No router library: six pages don't need one.
 */
function routeFromHash(): Route {
  const session = /^#session\/(\d{1,15})$/.exec(window.location.hash);
  if (session?.[1] !== undefined) return { page: "session", sessionId: Number(session[1]) };
  switch (window.location.hash) {
    case "#timeline":
      return { page: "timeline", sessionId: null };
    case "#search":
      return { page: "search", sessionId: null };
    case "#settings":
      return { page: "settings", sessionId: null };
    case "#event-log":
      return { page: "event-log", sessionId: null };
    default:
      return { page: "home", sessionId: null };
  }
}

export function App() {
  const bridge = useMemo(() => readBridge(), []);
  const api = useMemo(() => createApiClient(bridge), [bridge]);
  const icons = useMemo(() => new AppIconCache(api), [api]);
  const [route, setRoute] = useState<Route>(routeFromHash);
  const { page } = route;
  // Where a session was opened from, so Back goes there and not out of the app.
  const [cameFrom, setCameFrom] = useState<Page>("home");
  // The moment the Timeline opens at. Another key mounts a fresh Timeline.
  const [target, setTarget] = useState<{ key: number; ts: number | null }>({ key: 0, ts: null });
  // Kept here, so it is still there when you come back from the Timeline.
  const [query, setQuery] = useState("");
  const [searchFocus, setSearchFocus] = useState(0);
  // Changes when you pick another one; the bridge has the one from startup.
  const [hotkey, setHotkey] = useState(bridge.hotkey);
  const [status, refreshStatus] = useRefreshablePolling(
    useMemo(() => () => api.fetchStatus(), [api]),
    STATUS_POLL_MS,
  );
  const storageState = usePolling(
    useMemo(() => () => api.fetchStorage(), [api]),
    STORAGE_POLL_MS,
  );
  const storage = latestOf(storageState);
  const lastStatus = latestOf(status);
  // The tray can switch text reading: the settings are asked again when it did.
  const settings = useSettings(
    api,
    `${String(lastStatus?.textReadingEnabled)} ${String(lastStatus?.settingsError)}`,
  );

  const navigate = (next: Page): void => {
    window.location.hash = next === "home" ? "" : next;
    setRoute({ page: next, sessionId: null });
  };
  const openSession = (id: number): void => {
    setCameFrom(page === "session" ? cameFrom : page);
    window.location.hash = `session/${String(id)}`;
    setRoute({ page: "session", sessionId: id });
  };

  // The browser's own Back and Forward, which only change the hash.
  useEffect(() => {
    const onHash = (): void => setRoute(routeFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // The global shortcut: Search, ready to type over. Absent in a plain browser.
  useEffect(
    () =>
      bridge.onOpenSearch?.(() => {
        window.location.hash = "search";
        setRoute({ page: "search", sessionId: null });
        setSearchFocus((token) => token + 1);
      }),
    [bridge],
  );

  // Escape hides the window, unless something open on the page used it first.
  useEffect(() => {
    const { hideWindow } = bridge;
    if (hideWindow === undefined) return;
    const onKey = (event: KeyboardEvent): void => {
      // A dialog closes on Escape by itself, after this.
      if (document.querySelector("dialog[open]") !== null) return;
      if (event.key === "Escape" && !event.defaultPrevented) hideWindow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bridge]);

  return (
    <AppIconContext value={icons}>
      <div className="min-h-screen">
        <Sidebar
          api={api}
          page={page}
          onNavigate={(next) => {
            // From the menu the Timeline opens at now, not at a moment searched earlier.
            if (next === "timeline") setTarget(({ key }) => ({ key: key + 1, ts: null }));
            navigate(next);
          }}
          status={status}
          onStatusChanged={refreshStatus}
          settings={settings.settings}
          storage={storage}
          hotkey={hotkey}
        />
        <main className="ml-sidebar px-9 py-8">
          {page === "home" && (
            <HomePage
              api={api}
              hotkey={hotkey}
              onSearch={(words) => {
                setQuery(words);
                navigate("search");
              }}
              onOpenSession={openSession}
            />
          )}
          {page === "session" && route.sessionId !== null && (
            <SessionPage
              api={api}
              sessionId={route.sessionId}
              onBack={() => navigate(cameFrom)}
              onShowInTimeline={(ts) => {
                setTarget(({ key }) => ({ key: key + 1, ts }));
                navigate("timeline");
              }}
            />
          )}
          {page === "timeline" && (
            <TimelinePage
              key={target.key}
              api={api}
              bridge={bridge}
              openAt={target.ts}
              onOpenSession={openSession}
            />
          )}
          {page === "search" && (
            <SearchPage
              api={api}
              query={query}
              onQueryChange={setQuery}
              focusToken={searchFocus}
              onOpenSession={openSession}
              onShowInTimeline={(ts) => {
                setTarget(({ key }) => ({ key: key + 1, ts }));
                navigate("timeline");
              }}
            />
          )}
          {page === "settings" && (
            <SettingsPage
              api={api}
              bridge={bridge}
              state={settings}
              unreadable={lastStatus?.settingsError ?? null}
              storage={storage}
              hotkey={hotkey}
              onHotkeyChange={setHotkey}
            />
          )}
          {page === "event-log" && <EventLogPage api={api} />}
        </main>
      </div>
    </AppIconContext>
  );
}

/** What was last polled, also while core doesn't answer. */
function latestOf<T>(state: PollState<T>): T | null {
  return state.status === "ok" ? state.data : state.status === "error" ? state.lastData : null;
}
