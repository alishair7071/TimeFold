import type { Session } from "@timefold/contracts";
import { useCallback } from "react";
import type { ApiClient } from "./create-api-client";
import { formatMoment, formatTime } from "./local-time";
import { useLoaded } from "./use-snapshot";

/**
 * "Text on screen": the session's newest text. In the Timeline's detail panel
 * it is a short box; on the session's own page, `tall` gives it the room.
 */
export function SessionText({
  api,
  session,
  asOf,
  tall = false,
}: {
  api: ApiClient;
  session: Session;
  asOf: number;
  tall?: boolean;
}) {
  const load = useCallback(
    (signal: AbortSignal) => api.fetchSessionSnapshot(session.id, signal),
    [api, session.id],
  );
  // A session still going on may get new text with every refresh.
  const version = session.endedAt === null ? asOf : 0;
  const { data, error } = useLoaded(String(session.id), version, load);
  const snapshot = data?.snapshot ?? null;

  return (
    <section className={tall ? "" : "mt-6 border-t border-border pt-5"} aria-label="Text on screen">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-meta font-bold tracking-[0.06em] text-ink-muted uppercase">
          Text on screen
        </h3>
        {snapshot !== null && (
          <p className="text-right text-meta text-ink-muted">
            {data?.fromEarlierVisit === true
              ? `From an earlier visit, ${formatMoment(snapshot.ts, asOf)}`
              : `Read at ${formatTime(snapshot.ts)}`}
          </p>
        )}
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Captured text"
        className={`mt-2 overflow-y-auto rounded-control bg-page px-4 py-3 text-body break-words whitespace-pre-wrap text-ink-secondary focus-visible:outline-2 focus-visible:outline-accent ${tall ? "max-h-[60vh] min-h-[320px]" : "max-h-[240px]"}`}
      >
        {error !== null ? (
          <span className="text-danger-ink">Could not load the text: {error.message}</span>
        ) : data === undefined ? (
          <span className="text-ink-muted">Loading…</span>
        ) : snapshot === null ? (
          <span className="text-ink-muted">
            No text for this session. Text is read after five seconds on a page, and some apps
            can&apos;t be read.
          </span>
        ) : (
          snapshot.content.text
        )}
      </div>
    </section>
  );
}
