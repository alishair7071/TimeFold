import { useEffect, useMemo, useState } from "react";
import { AppIconCache } from "./app-icon-cache";
import { createApiClient } from "./create-api-client";
import { EventLogPage } from "./EventLogPage";
import { HomePage } from "./HomePage";
import { readBridge } from "./read-bridge";
import { Sidebar, type Page } from "./Sidebar";
import { TimelinePage } from "./TimelinePage";
import { AppIconContext } from "./use-app-icon";
import { usePolling } from "./use-polling";

/** The sidebar's "is it recording?" card. Cheap endpoint, so it can stay lively. */
const STATUS_POLL_MS = 2_000;

/**
 * The page lives in the URL hash (#timeline), so a reload keeps you where you
 * were. No router library: three pages don't need one.
 */
function pageFromHash(): Page {
  switch (window.location.hash) {
    case "#timeline":
      return "timeline";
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
  // Changing the key mounts a fresh Timeline, which opens on today at now.
  const [timelineKey, setTimelineKey] = useState(0);
  const status = usePolling(
    useMemo(() => () => api.fetchStatus(), [api]),
    STATUS_POLL_MS,
  );

  const navigate = (next: Page): void => {
    window.location.hash = next === "home" ? "" : next;
    setPage(next);
  };

  // The global shortcut. Absent in a plain browser.
  useEffect(
    () =>
      bridge.onOpenTimeline?.(() => {
        window.location.hash = "timeline";
        setPage("timeline");
        setTimelineKey((key) => key + 1);
      }),
    [bridge],
  );

  return (
    <AppIconContext value={icons}>
      <div className="min-h-screen">
        <Sidebar page={page} onNavigate={navigate} status={status} hotkey={bridge.hotkey} />
        <main className="ml-sidebar px-9 py-8">
          {page === "home" && <HomePage api={api} hotkey={bridge.hotkey} />}
          {page === "timeline" && <TimelinePage key={timelineKey} api={api} bridge={bridge} />}
          {page === "event-log" && <EventLogPage api={api} />}
        </main>
      </div>
    </AppIconContext>
  );
}
