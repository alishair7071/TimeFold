import { ArrowLeft, CalendarDays } from "lucide-react";
import { useCallback } from "react";
import { identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { Card } from "./components/Card";
import type { ApiClient } from "./create-api-client";
import { formatDuration } from "./format-duration";
import { formatClock, formatDate } from "./local-time";
import { windowTitle } from "./SessionRow";
import { SessionText } from "./SessionText";
import { useLoaded } from "./use-snapshot";
import { useNow } from "./use-now";

const NOW_TICK_MS = 10_000;

interface SessionPageProps {
  api: ApiClient;
  /** The id of the focus event that began it: a session has no id of its own. */
  sessionId: number;
  onBack: () => void;
  onShowInTimeline: (ts: number) => void;
}

/**
 * One session on a page of its own, at #session/<id>. Every list of sessions
 * opens it, and so does its own address after a reload: it asks core for the
 * session by id rather than looking through a day.
 */
export function SessionPage({ api, sessionId, onBack, onShowInTimeline }: SessionPageProps) {
  const now = useNow(NOW_TICK_MS);
  const load = useCallback(
    (signal: AbortSignal) => api.fetchSession(sessionId, signal),
    [api, sessionId],
  );
  // A session still going on gets longer, and may get new text, as you watch.
  const { data: session, error } = useLoaded(String(sessionId), now, load);
  const app = session === undefined ? null : identifyApp(session);
  const open = session?.endedAt === null;
  const end = session === undefined ? now : (session.endedAt ?? Math.max(now, session.end));

  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className="mb-5 flex items-center gap-2 rounded-control px-2 py-1.5 text-body font-semibold text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ArrowLeft size={18} strokeWidth={2} aria-hidden />
        Back
      </button>

      {error !== null ? (
        <Card className="px-8 py-12 text-center">
          <h1 className="text-card-title">This session isn&apos;t here</h1>
          <p className="mx-auto mt-2 max-w-[460px] text-body text-ink-secondary">
            It may have been deleted, or its history may have passed the time you keep. (
            {error.message})
          </p>
        </Card>
      ) : session === undefined || app === null ? (
        <p className="py-10 text-body text-ink-muted">Loading…</p>
      ) : (
        <>
          <header className="mb-6 flex flex-wrap items-start justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4">
              <AppTile app={session} />
              <div className="min-w-0">
                <h1 className="truncate text-title">{app.name}</h1>
                {/* Titles can change during a session; this is the one it began with. */}
                <p className="mt-1 line-clamp-2 text-[15px] break-words text-ink-secondary">
                  {windowTitle(session)}
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-title tabular-nums">
                {formatDuration(end - session.startedAt)}
                {open && <span className="text-[15px] text-ink-muted"> so far</span>}
              </p>
              <p className="mt-1 text-[15px] text-ink-secondary">
                {formatClock(session.startedAt)} – {open ? "now" : formatClock(end)}
              </p>
            </div>
          </header>

          <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-4">
            <Card className="px-7 py-7">
              <SessionText api={api} session={session} asOf={now} tall />
            </Card>

            <Card className="px-7 py-7">
              <h2 className="text-card-title">Details</h2>
              <dl className="mt-4 flex flex-col gap-2.5">
                <Fact label="Day" value={formatDate(session.startedAt)} />
                <Fact label="Started" value={formatClock(session.startedAt)} />
                <Fact label="Ended" value={open ? "Still going" : formatClock(end)} />
                <Fact label="Duration" value={formatDuration(end - session.startedAt)} />
                <Fact label="App" value={session.app ?? "Not named by Windows"} />
                <Fact
                  label="Came after"
                  value={session.followsPrevious ? "Another window" : "A break or a restart"}
                />
              </dl>
              <button
                type="button"
                onClick={() => onShowInTimeline(session.startedAt)}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-control bg-accent px-4 py-2.5 text-body font-bold text-white hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <CalendarDays size={18} strokeWidth={2} aria-hidden />
                Show in timeline
              </button>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-body">
      <dt className="shrink-0 text-ink-muted">{label}</dt>
      <dd className="truncate text-right font-medium">{value}</dd>
    </div>
  );
}
