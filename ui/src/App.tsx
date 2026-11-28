import { useMemo } from "react";
import { Card } from "./components/Card";
import { Pill } from "./components/Pill";
import { createApiClient } from "./create-api-client";
import { readBridge } from "./read-bridge";
import { Sidebar } from "./Sidebar";
import { SwitchList } from "./SwitchList";
import { usePolling } from "./use-polling";

/** Twice a second keeps "switch app, see it appear" under a second end to end. */
const POLL_MS = 500;
const VISIBLE_EVENTS = 200;

export function App() {
  const api = useMemo(() => createApiClient(readBridge()), []);
  const events = usePolling(
    useMemo(
      () => async () => {
        const response = await api.fetchEvents(VISIBLE_EVENTS);
        // "Today" and "Yesterday" are judged against when the data arrived.
        // Reading the clock during render would break React's purity rule.
        return { ...response, receivedAt: Date.now() };
      },
      [api],
    ),
    POLL_MS,
  );
  const status = usePolling(
    useMemo(() => () => api.fetchStatus(), [api]),
    POLL_MS,
  );

  const latest =
    events.status === "ok"
      ? events.data
      : events.status === "error"
        ? (events.lastData ?? undefined)
        : undefined;
  const rows = latest?.events;

  return (
    <div className="min-h-screen">
      <Sidebar status={status} />
      <main className="ml-sidebar px-9 py-8">
        <header className="mb-7">
          <h1 className="text-title">Timeline</h1>
          <p className="mt-1.5 text-[15px] text-ink-secondary">
            Every app switch on this computer, newest first
          </p>
        </header>

        {events.status === "error" && (
          <p
            role="alert"
            className="mb-4 rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
          >
            Could not load switches: {events.error.message}
          </p>
        )}

        <Card className="max-w-[960px] px-6 pt-6 pb-4">
          <div className="mb-3 flex items-center justify-between px-2">
            <h2 className="text-card-title">App switches</h2>
            {rows !== undefined && rows.length > 0 && (
              <Pill>
                {rows.length === VISIBLE_EVENTS
                  ? `Latest ${String(VISIBLE_EVENTS)}`
                  : `${String(rows.length)} so far`}
              </Pill>
            )}
          </div>
          {latest === undefined ? (
            <p className="px-2 py-10 text-center text-body text-ink-muted">Loading…</p>
          ) : (
            <SwitchList events={latest.events} nowMs={latest.receivedAt} />
          )}
        </Card>
      </main>
    </div>
  );
}
