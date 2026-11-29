import { useMemo } from "react";
import { Card } from "./components/Card";
import { Pill } from "./components/Pill";
import type { ApiClient } from "./create-api-client";
import { EventLog } from "./EventLog";
import { usePolling } from "./use-polling";

/** Core flushes events every 2 s at most, so faster polling would show nothing new. */
const POLL_MS = 1_000;
const VISIBLE_EVENTS = 200;

/** Debug page: the raw event log, every type, newest first. */
export function EventLogPage({ api }: { api: ApiClient }) {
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

  const latest =
    events.status === "ok"
      ? events.data
      : events.status === "error"
        ? (events.lastData ?? undefined)
        : undefined;

  return (
    <>
      <header className="mb-7">
        <h1 className="text-title">Event log</h1>
        <p className="mt-1.5 text-[15px] text-ink-secondary">
          Everything capture and core recorded, newest first. Durations are worked out from this.
        </p>
      </header>

      {events.status === "error" && (
        <p
          role="alert"
          className="mb-4 rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
        >
          Could not load events: {events.error.message}
        </p>
      )}

      <Card className="max-w-[960px] px-6 pt-6 pb-4">
        <div className="mb-3 flex items-center justify-between px-2">
          <h2 className="text-card-title">Events</h2>
          {latest !== undefined && latest.events.length > 0 && (
            <Pill>
              {latest.events.length === VISIBLE_EVENTS
                ? `Latest ${String(VISIBLE_EVENTS)}`
                : `${String(latest.events.length)} so far`}
            </Pill>
          )}
        </div>
        {latest === undefined ? (
          <p className="px-2 py-10 text-center text-body text-ink-muted">Loading…</p>
        ) : (
          <EventLog events={latest.events} nowMs={latest.receivedAt} />
        )}
      </Card>
    </>
  );
}
