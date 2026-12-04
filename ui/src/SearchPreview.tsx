import type { SearchResult } from "@timefold/contracts";
import { useCallback, useEffect, useRef } from "react";
import { identifyApp, namedApp } from "./app-identity";
import { Card } from "./components/Card";
import { HighlightedText } from "./components/HighlightedText";
import type { ApiClient } from "./create-api-client";
import { formatDate, formatTime } from "./local-time";
import { useLoaded } from "./use-snapshot";

interface SearchPreviewProps {
  api: ApiClient;
  result: SearchResult;
  query: string;
  onShowInTimeline: (ts: number) => void;
  /** Opens the session's own page. Absent for a moment that is no session. */
  onOpenSession: (id: number) => void;
}

/** The selected result's whole text, and the ways on to its moment. */
export function SearchPreview({
  api,
  result,
  query,
  onShowInTimeline,
  onOpenSession,
}: SearchPreviewProps) {
  const { snapshotId, ts, app, title, session } = result;
  const load = useCallback(
    (signal: AbortSignal) => api.fetchSnapshot(snapshotId ?? 0, query, signal),
    [api, snapshotId, query],
  );
  const { data, error } = useLoaded(
    snapshotId === null ? null : `${String(snapshotId)}:${query}`,
    0,
    load,
  );

  // Bring the first match into view: it can be thousands of characters down.
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = text.current;
    const mark = box?.querySelector("mark");
    if (box === null || !(mark instanceof HTMLElement)) return;
    box.scrollTop = mark.offsetTop - box.offsetTop - box.clientHeight / 3;
  }, [data]);

  return (
    <Card className="sticky top-8 px-6 py-6">
      <h2 className="text-meta font-bold tracking-[0.06em] text-ink-muted uppercase">Preview</h2>
      <p className="mt-3 text-card-title break-words">
        {title.text === "" ? "Untitled window" : title.text}
      </p>
      <p className="mt-0.5 text-body text-ink-secondary">
        {identifyApp(namedApp(app)).name} · {formatDate(ts)}, {formatTime(ts)}
      </p>
      {session === null && (
        <p className="mt-2 text-meta text-ink-muted">
          Read while there was no input for a while, so this time isn&apos;t counted as a session.
        </p>
      )}

      <h3 className="mt-5 text-meta font-bold tracking-[0.06em] text-ink-muted uppercase">
        Text found on screen
      </h3>
      <div
        ref={text}
        tabIndex={0}
        role="region"
        aria-label="Text found on screen"
        className="mt-2 max-h-[46vh] min-h-[96px] overflow-y-auto rounded-control bg-page px-4 py-3 text-body break-words whitespace-pre-wrap text-ink-secondary focus-visible:outline-2 focus-visible:outline-accent"
      >
        {snapshotId === null ? (
          <p className="text-ink-muted">Title match only. No text was read during this visit.</p>
        ) : error !== null ? (
          <p className="text-danger-ink">Could not load the text: {error.message}</p>
        ) : data === undefined ? (
          <p className="text-ink-muted">Loading…</p>
        ) : (
          <>
            <HighlightedText value={data.content} />
            {data.truncated && (
              <p className="mt-3 text-meta text-ink-muted">
                There was more text than TimeFold keeps. This is the beginning.
              </p>
            )}
          </>
        )}
      </div>

      {session !== null && (
        <button
          type="button"
          onClick={() => onOpenSession(result.focusEventId)}
          className="mt-4 w-full rounded-control border border-border bg-surface px-4 py-2.5 text-body font-semibold hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Open this session
        </button>
      )}
      <button
        type="button"
        onClick={() => onShowInTimeline(ts)}
        className="mt-3 w-full rounded-control bg-accent px-4 py-2.5 text-body font-bold text-white hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Show in timeline
      </button>
    </Card>
  );
}
