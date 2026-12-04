import { AppWindow, Clock, Target } from "lucide-react";
import { identifyApp } from "./app-identity";
import { Card } from "./components/Card";
import { StatCard } from "./components/StatCard";
import { formatDuration } from "./format-duration";
import { formatClock, formatShortDate, localDayKey } from "./local-time";
import { TopApps } from "./TopApps";
import { busiestDay, busiestHour, type WeekRow } from "./week-grid";
import type { WeekData } from "./use-week";

/** Hours labelled under the grid; every hour would not fit. */
const LABEL_EVERY = 3;

interface WeekViewProps {
  data: WeekData;
  /** Local midnight of today, for marking it and for leaving the future blank. */
  today: number;
  /** Opens the Day view at this moment. */
  onPick: (ts: number) => void;
}

/**
 * A week as seven days of hours: each cell is one local hour, shaded by how
 * much of it was active against the week's busiest hour. Click any hour to
 * open that moment in the Day view.
 */
export function WeekView({ data, today, onPick }: WeekViewProps) {
  const { rows, summary } = data;
  const busiest = busiestHour(rows);
  const day = busiestDay(rows);
  const longest = summary.longestSession;
  // The current week is only as long as it has got: an average over seven days
  // would read low on a Tuesday.
  const daysSoFar = rows.filter((row) => row.day <= today).length || rows.length;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-4">
        <StatCard
          label="Active time"
          value={formatDuration(summary.activeMs)}
          icon={Clock}
          tone="accent"
          detail={`${formatDuration(Math.round(summary.activeMs / daysSoFar))} a day on average`}
        />
        <StatCard
          label="Busiest day"
          value={day === null ? "—" : formatShortDate(day.day)}
          icon={AppWindow}
          tone="slack"
          detail={day === null ? "Nothing recorded this week" : formatDuration(day.activeMs)}
        />
        <StatCard
          label="Longest focus"
          value={longest === null ? "—" : formatDuration(longest.durationMs)}
          icon={Target}
          tone="vscode"
          detail={
            longest === null
              ? "Nothing recorded this week"
              : `${identifyApp(longest).name}, ${formatShortDate(longest.start)} ${formatClock(longest.start)}`
          }
        />
      </div>

      <Card className="px-7 py-6">
        <h2 className="text-card-title">Hours of the week</h2>
        <p className="mt-0.5 text-body text-ink-secondary">
          Each square is an hour, darker where you were busier — click one to open that moment
        </p>
        <div className="mt-5 flex flex-col gap-1.5">
          {rows.map((row) => (
            <DayRow
              key={row.day}
              row={row}
              busiest={busiest}
              isToday={localDayKey(row.day) === localDayKey(today)}
              future={row.day > today}
              onPick={onPick}
            />
          ))}
          <HourAxis hours={rows[0]?.hours.length ?? 24} />
        </div>
      </Card>

      <Card className="px-7 py-6">
        <h2 className="mb-5 text-card-title">Top apps this week</h2>
        <TopApps apps={summary.apps} activeMs={summary.activeMs} />
      </Card>
    </div>
  );
}

function DayRow({
  row,
  busiest,
  isToday,
  future,
  onPick,
}: {
  row: WeekRow;
  busiest: number;
  isToday: boolean;
  future: boolean;
  onPick: (ts: number) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => onPick(row.day)}
        className={`w-[104px] shrink-0 rounded-control px-2 py-1 text-left text-body hover:bg-page focus-visible:outline-2 focus-visible:outline-accent ${
          isToday ? "font-bold text-ink" : "text-ink-secondary"
        }`}
      >
        {formatShortDate(row.day)}
      </button>
      <div className="flex flex-1 gap-[3px]">
        {row.hours.map((hour) => (
          <button
            key={hour.from}
            type="button"
            onClick={() => onPick(hour.from)}
            aria-label={`${formatShortDate(row.day)} ${formatClock(hour.from)}: ${
              hour.activeMs === 0 ? "nothing recorded" : formatDuration(hour.activeMs)
            }`}
            title={`${formatClock(hour.from)} – ${formatClock(hour.to)}: ${
              hour.activeMs === 0 ? "nothing recorded" : formatDuration(hour.activeMs)
            }`}
            className={`h-7 flex-1 rounded-[5px] hover:ring-2 hover:ring-accent/40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${shadeOf(hour.activeMs, busiest)}`}
          />
        ))}
      </div>
      <p
        className={`w-[64px] shrink-0 text-right text-body tabular-nums ${
          row.activeMs === 0 ? "text-ink-muted" : "text-ink-secondary"
        }`}
      >
        {row.activeMs === 0 ? (future ? "" : "—") : formatDuration(row.activeMs)}
      </p>
    </div>
  );
}

function HourAxis({ hours }: { hours: number }) {
  return (
    <div className="flex items-center gap-3" aria-hidden>
      <span className="w-[104px] shrink-0" />
      <div className="flex flex-1 gap-[3px]">
        {Array.from({ length: hours }, (_, hour) => (
          <span key={hour} className="flex-1 text-center text-meta text-ink-muted">
            {hour % LABEL_EVERY === 0 ? String(hour).padStart(2, "0") : ""}
          </span>
        ))}
      </div>
      <span className="w-[64px] shrink-0" />
    </div>
  );
}

/** Five steps, measured against the week's busiest hour. */
function shadeOf(activeMs: number, busiest: number): string {
  if (activeMs === 0) return "bg-page";
  const share = busiest === 0 ? 0 : activeMs / busiest;
  if (share < 0.25) return "bg-accent-soft";
  if (share < 0.5) return "bg-accent-light";
  if (share < 0.75) return "bg-accent-mid";
  return "bg-accent";
}
