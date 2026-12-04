import type { AppRef, Session, UiBridge } from "@timefold/contracts";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Card } from "./components/Card";
import { SegmentedControl } from "./components/SegmentedControl";
import type { ApiClient } from "./create-api-client";
import { DayPicker } from "./DayPicker";
import { findSession, MAX_SEARCH_DAYS, type SessionKey } from "./find-session";
import { addDays, hourBoundaries, localMidnight } from "./local-time";
import { Playhead } from "./Playhead";
import { SessionDetail } from "./SessionDetail";
import { SessionList } from "./SessionList";
import { TimelineLanes } from "./TimelineLanes";
import { indexAt, lastStartingAtOrBefore, layoutLanes, momentOfApp } from "./timeline-layout";
import { useDay } from "./use-day";
import { useNow } from "./use-now";
import { useWeek } from "./use-week";
import { WeekView } from "./WeekView";
import { weekStart } from "./week-grid";

const NOW_TICK_MS = 10_000;
const VIEWS = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
] as const;
type View = (typeof VIEWS)[number]["value"];

/** Pick any moment of any day and see what you were doing. */
export function TimelinePage({
  api,
  bridge,
  openAt,
  onOpenSession,
}: {
  api: ApiClient;
  bridge: UiBridge;
  /** The moment to open at; null opens on today at now. */
  openAt: number | null;
  /** Opens one session's own page. */
  onOpenSession: (id: number) => void;
}) {
  const now = useNow(NOW_TICK_MS);
  const today = localMidnight(now);
  // Null means "today": left alone, the page moves on by itself at midnight.
  const [pickedDay, setPickedDay] = useState<number | null>(
    openAt === null ? null : localMidnight(openAt),
  );
  // Null means "now" on today, and the first session on any other day.
  const [pickedTs, setPickedTs] = useState<number | null>(openAt);
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<View>("day");

  const day = pickedDay ?? today;
  const isToday = day === today;
  const shownWeek = weekStart(day);
  const thisWeek = weekStart(today);
  const atLatest = view === "day" ? isToday : shownWeek === thisWeek;
  const dayRange = useMemo(() => ({ from: day, to: addDays(day, 1) }), [day]);
  const { data, error, connected } = useDay(api, bridge, dayRange, isToday);

  const goTo = useCallback(
    (nextDay: number | null, ts: number | null): void => {
      setNotice("");
      setPickedDay(nextDay);
      setPickedTs(ts);
    },
    // All three are setState functions, and so never change.
    [setNotice, setPickedDay, setPickedTs],
  );
  const goToDay = (next: number): void => {
    if (next > today) return;
    goTo(next === today ? null : next, null);
  };
  /** The arrows and Shift+arrows move by a day or a week, whichever is shown. */
  const goToWeek = (next: number): void => {
    if (next > thisWeek) return;
    // Anchored on the week's Monday, except this week, which follows today.
    goTo(next === thisWeek ? null : next, null);
  };
  const stepRange = (back: boolean): void => {
    const by = back ? -1 : 1;
    if (view === "day") goToDay(addDays(day, by));
    else goToWeek(addDays(shownWeek, by * 7));
  };
  // Picking a moment also pins its day. Otherwise, left open past midnight, the
  // page would move to the new day with the playhead still on the old one.
  const select = useCallback(
    (ts: number): void => {
      goTo(day, ts);
    },
    [goTo, day],
  );

  // Asked again as the clock ticks only while it is the current week.
  const week = useWeek(api, shownWeek, shownWeek === thisWeek ? now : 0);
  const sessions = data?.sessions;
  const selectInApp = useCallback(
    (clicked: number, app: AppRef): void => {
      select((sessions === undefined ? null : momentOfApp(sessions, app, clicked)) ?? clicked);
    },
    [select, sessions],
  );
  const newestFirst = useMemo(() => sessions?.toReversed(), [sessions]);
  const lanes = useMemo(() => (sessions === undefined ? [] : layoutLanes(sessions)), [sessions]);
  const hours = useMemo(() => hourBoundaries(dayRange), [dayRange]);
  // Following "now" uses the moment the data was read: the open session is
  // known to cover that, and not necessarily any later moment.
  const ts = pickedTs ?? (isToday ? (data?.requestedAt ?? now) : (sessions?.[0]?.start ?? day));
  const selected = sessions?.[indexAt(sessions, ts)] ?? null;

  const searching = useRef(false);
  const step = (direction: "before" | "after"): void => {
    if (sessions === undefined || searching.current) return;
    const neighbour = neighbourInDay(sessions, ts, selected, direction);
    if (neighbour !== undefined) {
      select(neighbour.start);
      return;
    }
    if (direction === "after" && isToday) {
      setNotice("This is the latest session.");
      return;
    }
    searching.current = true;
    setNotice("");
    findSession(
      api,
      direction,
      originOf(sessions, ts, direction),
      direction === "before" ? day : dayRange.to,
    )
      .then((found) => {
        if (found === null) {
          setNotice(
            `No ${direction === "before" ? "earlier" : "later"} session within ${String(MAX_SEARCH_DAYS)} days.`,
          );
          return;
        }
        goTo(localMidnight(found.startedAt), found.startedAt);
      })
      .catch((cause: unknown) => setNotice(`Could not search: ${String(cause)}`))
      .finally(() => {
        searching.current = false;
      });
  };

  // Re-registered on every render, so the handler always sees current state.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("input, textarea, select, [contenteditable], [data-shortcuts=off]") !== null
      ) {
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const back = event.key === "ArrowLeft";
        if (event.shiftKey || view === "week") stepRange(back);
        else step(back ? "before" : "after");
      } else if (event.key.toLowerCase() === "t" && !event.shiftKey) {
        goTo(null, null);
      } else {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-title">Timeline</h1>
          <p className="mt-1.5 text-[15px] text-ink-secondary">
            {view === "day"
              ? "Scrub through your day — click any block to jump to that moment"
              : "Seven days of hours — click any hour to open that moment"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-control border border-border bg-surface p-1">
            <DayButton
              label={view === "day" ? "Previous day" : "Previous week"}
              onClick={() => stepRange(true)}
            >
              <ChevronLeft size={18} strokeWidth={2} aria-hidden />
            </DayButton>
            <DayPicker api={api} selected={day} today={today} onPick={goToDay} />
            <DayButton
              label={view === "day" ? "Next day" : "Next week"}
              disabled={atLatest}
              onClick={() => stepRange(false)}
            >
              <ChevronRight size={18} strokeWidth={2} aria-hidden />
            </DayButton>
          </div>
          <SegmentedControl label="View" options={VIEWS} value={view} onChange={setView} />
          <button
            type="button"
            onClick={() => goTo(null, null)}
            className="rounded-control bg-accent px-4 py-2.5 text-body font-bold text-white hover:bg-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {view === "day" ? "Jump to now" : "This week"}
          </button>
        </div>
      </header>

      {view === "day" && error !== null && (
        <p
          role="alert"
          className="mb-4 rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
        >
          Could not load this day: {error.message}
        </p>
      )}
      {view === "day" && !connected && (
        <p role="status" className="mb-4 text-body text-ink-muted">
          Live updates are paused. Reconnecting…
        </p>
      )}
      {view === "day" && data?.truncated === true && (
        <p role="status" className="mb-4 text-body text-ink-muted">
          This day has more than 20,000 sessions. The earliest ones are not shown.
        </p>
      )}

      {view === "week" ? (
        week.error !== null ? (
          <p
            role="alert"
            className="rounded-control border border-danger-border bg-danger-soft px-4 py-3 text-body text-danger-ink"
          >
            Could not load this week: {week.error.message}
          </p>
        ) : week.data === undefined ? (
          <p className="py-10 text-body text-ink-muted">Loading…</p>
        ) : (
          <WeekView
            data={week.data}
            today={today}
            onPick={(ts) => {
              setView("day");
              goTo(localMidnight(ts), ts);
            }}
          />
        )
      ) : sessions === undefined || newestFirst === undefined ? (
        <p className="py-10 text-body text-ink-muted">{error === null ? "Loading…" : ""}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <Card className="px-7 pt-5 pb-6">
            <div className="relative pb-1">
              <TimelineLanes lanes={lanes} range={dayRange} hours={hours} onSelect={selectInApp} />
              {lanes.length === 0 ? (
                <p className="py-8 text-center text-body text-ink-muted">
                  Nothing recorded on this day.
                </p>
              ) : (
                <Playhead ts={ts} range={dayRange} onMove={select} />
              )}
            </div>
            <p aria-live="polite" className="sr-only">
              {notice}
            </p>
            {notice !== "" && <p className="mt-3 text-body text-ink-muted">{notice}</p>}
          </Card>

          <div className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-4">
            <Card className="px-6 pt-6 pb-4">
              <div className="mb-3 flex items-center justify-between px-3">
                <h2 className="text-card-title">Sessions</h2>
                <p className="text-body text-ink-muted">
                  {sessions.length.toLocaleString()} {isToday ? "today" : "that day"}
                </p>
              </div>
              {sessions.length === 0 ? (
                <p className="px-3 py-6 text-body text-ink-muted">No sessions on this day.</p>
              ) : (
                <SessionList
                  sessions={newestFirst}
                  selectedId={selected?.id ?? null}
                  onSelect={({ start }) => select(start)}
                />
              )}
            </Card>
            <SessionDetail
              api={api}
              session={selected}
              ts={ts}
              asOf={data?.requestedAt ?? now}
              onOpen={onOpenSession}
            />
          </div>
        </div>
      )}
    </>
  );
}

/** The previous or next session within the loaded day. */
function neighbourInDay(
  sessions: readonly Session[],
  ts: number,
  selected: Session | null,
  direction: "before" | "after",
): Session | undefined {
  const index = lastStartingAtOrBefore(sessions, ts);
  if (direction === "after") return sessions[index + 1];
  // In a gap, "previous" is the session just before the gap.
  return sessions[selected === null ? index : index - 1];
}

/** Where a search outside the day starts from. */
function originOf(
  sessions: readonly Session[],
  ts: number,
  direction: "before" | "after",
): SessionKey {
  const edge = direction === "before" ? sessions[0] : sessions.at(-1);
  return edge ?? { startedAt: ts, id: 0 };
}

function DayButton({
  label,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-[8px] text-ink-secondary hover:bg-page focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-35 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
