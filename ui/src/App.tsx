import { useMemo, useState } from "react";
import { createApiClient } from "./create-api-client";
import { EventLogPage } from "./EventLogPage";
import { HomePage } from "./HomePage";
import { readBridge } from "./read-bridge";
import { Sidebar, type Page } from "./Sidebar";
import { usePolling } from "./use-polling";

/** The sidebar's "is it recording?" card. Cheap endpoint, so it can stay lively. */
const STATUS_POLL_MS = 2_000;

/**
 * The page lives in the URL hash (#event-log), so a reload keeps you where you
 * were. No router library: two pages don't need one.
 */
function pageFromHash(): Page {
  return window.location.hash === "#event-log" ? "event-log" : "home";
}

export function App() {
  const api = useMemo(() => createApiClient(readBridge()), []);
  const [page, setPage] = useState<Page>(pageFromHash);
  const status = usePolling(
    useMemo(() => () => api.fetchStatus(), [api]),
    STATUS_POLL_MS,
  );

  const navigate = (next: Page): void => {
    window.location.hash = next === "home" ? "" : next;
    setPage(next);
  };

  return (
    <div className="min-h-screen">
      <Sidebar page={page} onNavigate={navigate} status={status} />
      <main className="ml-sidebar px-9 py-8">
        {page === "home" ? <HomePage api={api} /> : <EventLogPage api={api} />}
      </main>
    </div>
  );
}
