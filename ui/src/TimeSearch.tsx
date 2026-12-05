import type { Session, SummaryResponse } from "@timefold/contracts";
import { AppWindow, ArrowRight, CalendarDays, Clock, Layers } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { identifyApp } from "./app-identity";
import { AppTile } from "./components/AppTile";
import { Card } from "./components/Card";
import { Pill } from "./components/Pill";
import { SegmentedControl } from "./components/SegmentedControl";
import { StatCard } from "./components/StatCard";
import type { ApiClient } from "./create-api-client";
import { DayPicker } from "./DayPicker";
import { formatDuration } from "./format-duration";
import { formatClock, formatDate, formatDay, formatTime, localMidnight } from "./local-time";
import { atClock, clockValue, momentRange, parseClock, spanRange } from "./moment-range";
import { SessionRow } from "./SessionRow";
import { useLoaded } from "./use-snapshot";

/** Enough for the busiest hour; a whole day's worth is the Timeline's job. */
const MAX_SESSIONS = 500;

const MODES = [
  { value: "moment", label: "At a moment" },
  { value: "span", label: "Between two times" },
] as const;
type Mode = (typeof MODES)[number]["value"];

/** What was found, for whichever question was asked. */
type Found =
  | { mode: "moment"; session: Session | null }
  | { mode: "span"; sessions: Session[]; summary: SummaryResponse; capped: boolean };

interface TimeSearchProps {
  api: ApiClient;
  /** Ticks slowly; the default times come from it and "today" follows it. */
  now: number;
  onOpenSession: (id: number) => void;
  onShowInTimeline: (ts: number) => void;
}

/**
 * Search by time instead of by words: name an instant and see the session that
 * was open then, or name two times and see every app used in between.
 *
 * Core needs no new endpoint for either. A session is returned when it overlaps
 * the range asked for, so one millisecond answers "what was open at 14:22:08".
 */
export function TimeSearch({ api, now, onOpenSession, onShowInTimeline }: TimeSearchProps) {
  const today = localMidnight(now);
  const [day, setDay] = useState(today);
  const [mode, setMode] = useState<Mode>("moment");
  const [at, setAt] = useState(() => clockValue(now));
  const [until, setUntil] = useState(() => clockValue(now));

  const from = parseClock(at);
  const to = parseClock(until);
  const range =
    from === null
      ? null
      : mode === "moment"
        ? momentRange(atClock(day, from))
        : to === null
          ? null
          : spanRange(day, from, to);

  // The two numbers, not the object: a fresh object every render would ask again.
  const asked = { from: range?.from ?? 0, to: range?.to ?? 0 };
  const load = useCallback(
    async (): Promise<Found> => {
      if (mode === "moment") {
        const { sessions } = await api.fetchSessions(asked, { limit: 1 });
        return { mode, session: sessions[0] ?? null };
      }
      const [{ sessions }, summary] = await Promise.all([
        api.fetchSessions(asked, { limit: MAX_SESSIONS }),
        api.fetchSummary(asked),
      ]);
      return { mode, sessions, summary, capped: sessions.length === MAX_SESSIONS };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `asked` is these two.
    [api, mode, asked.from, asked.to],
  );
  // The key holds everything asked for, so a new question drops the old answer.
  const key = range === null ? null : `${mode} ${String(range.from)} ${String(range.to)}`;
  const { data, error } = useLoaded(key, 0, load);

  const invalid =
    from === null
      ? "Pick a time first."
      : mode === "span" && to === null
        ? "Pick both times first."
        : range === null
          ? "The second time must be after the first."
          : null;

  return (
    <>
      <Card className="flex flex-wrap items-end gap-x-5 gap-y-4 px-7 py-6">
        <Field label="Day">
          <div className="flex items-center rounded-control border border-border bg-surface p-1">
            <DayPicker api={api} selected={day} today={today} onPick={setDay} />
          </div>
        </Field>
        <Field label="Question">
          <SegmentedControl label="Question" options={MODES} value={mode} onChange={setMode} />
        </Field>
        <Field label={mode === "moment" ? "Time" : "From"}>
          <TimeInput
            label={mode === "moment" ? "Time of day" : "From this time"}
            value={at}
            onChange={setAt}
          />
        </Field>
        {mode === "span" && (
          <>
            <ArrowRight size={18} strokeWidth={2} aria-hidden className="mb-2.5 text-ink-muted" />
            <Field label="To">
              <TimeInput label="Until this time" value={until} onChange={setUntil} />
            </Field>
          </>
        )}
        <button
          type="button"
          onClick={() => {
            setDay(today);
            setAt(clockValue(Date.now()));
            setUntil(clockValue(Date.now()));
          }}
          className="mb-0.5 rounded-control border border-border bg-surface px-4 py-2.5 text-body font-semibold text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          Now
        </button>
      </Card>

      <div className="mt-6">
        {invalid !== null ? (
          <Notice title="Pick a time">{invalid}</Notice>
        ) : error !== null ? (
          <p
            role="alert"
            className="rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
          >
            Could not look that up: {error.message}
          </p>
        ) : data === undefined ? (
          <p className="py-10 text-body text-ink-muted">Looking…</p>
        ) : data.mode === "moment" ? (
          <AtMoment
            session={data.session}
            at={from === null ? day : atClock(day, from)}
            now={now}
            onOpenSession={onOpenSession}
            onShowInTimeline={onShowInTimeline}
          />
        ) : (
          <OverSpan found={data} now={now} onOpenSession={onOpenSession} />
        )}
      </div>
    </>
  );
}

/** The one session covering the instant, with everything known about it. */
function AtMoment({
  session,
  at,
  now,
  onOpenSession,
  onShowInTimeline,
}: {
  session: Session | null;
  at: number;
  now: number;
  onOpenSession: (id: number) => void;
  onShowInTimeline: (ts: number) => void;
}) {
  if (session === null) {
    return (
      <Notice title={`Nothing recorded at ${formatTime(at)}`}>
        {at > now
          ? "That time hasn't happened yet."
          : "You were away, recording was paused, or nothing was in front for long enough to count."}
      </Notice>
    );
  }
  const app = identifyApp(session);
  return (
    <Card className="px-8 py-7">
      <p className="text-[15px] text-ink-secondary">
        At {formatTime(at)} on {formatDate(at)} you were in
      </p>
      <div className="mt-4 flex items-center gap-5">
        <AppTile app={session} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-title">{app.name}</h2>
          <p className="truncate text-body text-ink-secondary" title={session.title}>
            {session.title === "" ? "Untitled window" : session.title}
          </p>
        </div>
        <Pill tone={app.tone}>{formatDuration(session.durationMs)}</Pill>
      </div>
      <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-border pt-5">
        <Fact label="Started" value={formatClock(session.startedAt)} />
        <Fact
          label="Ended"
          value={session.endedAt === null ? "Still open" : formatClock(session.endedAt)}
        />
        <Fact label="Day" value={formatDay(session.startedAt, now)} />
      </dl>
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          onClick={() => onOpenSession(session.id)}
          className="rounded-control bg-accent px-4 py-2.5 text-body font-bold text-white hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Open this session
        </button>
        <button
          type="button"
          onClick={() => onShowInTimeline(at)}
          className="flex items-center gap-2 rounded-control border border-border bg-surface px-4 py-2.5 text-body font-semibold hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
        >
          <CalendarDays size={16} strokeWidth={2} aria-hidden />
          Show in timeline
        </button>
      </div>
    </Card>
  );
}

/** Every app and session between the two times. */
function OverSpan({
  found: { sessions, summary, capped },
  now,
  onOpenSession,
}: {
  found: Extract<Found, { mode: "span" }>;
  now: number;
  onOpenSession: (id: number) => void;
}) {
  if (sessions.length === 0) {
    return (
      <Notice title="Nothing recorded in those minutes">
        {summary.from > now
          ? "That time hasn't happened yet."
          : "You were away, recording was paused, or nothing was in front for long enough to count."}
      </Notice>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-4">
        <StatCard
          label="Active time"
          value={formatDuration(summary.activeMs)}
          icon={Clock}
          tone="accent"
          detail={`of ${formatDuration(summary.to - summary.from)} between ${formatClock(summary.from)} and ${formatClock(summary.to)}`}
        />
        <StatCard
          label="Apps used"
          value={String(summary.appCount)}
          icon={AppWindow}
          tone="slack"
          detail={`across ${String(summary.switchCount)} window ${summary.switchCount === 1 ? "switch" : "switches"}`}
        />
        <StatCard
          label="Sessions"
          value={`${String(sessions.length)}${capped ? "+" : ""}`}
          icon={Layers}
          tone="vscode"
          detail={capped ? "the newest of them, newest first" : "newest first"}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-4">
        <Card className="px-6 pt-6 pb-4">
          <h2 className="mb-3 px-3 text-card-title">Sessions in those minutes</h2>
          <ol>
            {sessions.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  onClick={() => onOpenSession(session.id)}
                  className="block w-full cursor-pointer rounded-control text-left hover:bg-page focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                  <SessionRow session={session} />
                </button>
              </li>
            ))}
          </ol>
        </Card>
        <Card className="px-7 py-6">
          <h2 className="mb-5 text-card-title">Apps in those minutes</h2>
          <ol className="flex flex-col gap-4">
            {summary.apps.map((total) => (
              <li key={total.app ?? ""} className="flex items-center gap-4">
                <AppTile app={total} />
                <span className="min-w-0 flex-1 truncate text-body font-semibold">
                  {identifyApp(total).name}
                </span>
                <Pill tone={identifyApp(total).tone}>{formatDuration(total.activeMs)}</Pill>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

/** A label above a control, so the row reads as one line of questions. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold tracking-[0.08em] text-ink-muted uppercase">
        {label}
      </span>
      {children}
    </div>
  );
}

/** Hours, minutes and seconds. `step` of one second is what shows the seconds. */
function TimeInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="time"
      step="1"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-control border border-border bg-surface px-3.5 py-2.5 text-body font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-accent"
    />
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-meta text-ink-muted">{label}</dt>
      <dd className="mt-0.5 text-body font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="px-8 py-12 text-center">
      <h2 className="text-card-title">{title}</h2>
      <p className="mx-auto mt-2 max-w-[460px] text-body text-ink-secondary">{children}</p>
    </Card>
  );
}
