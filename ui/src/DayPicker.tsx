import { CalendarDays } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "./create-api-client";
import { formatDuration } from "./format-duration";
import {
  addDays,
  formatDate,
  formatMonth,
  formatShortDate,
  weekdayIndex,
  weekdayNames,
} from "./local-time";

const DAYS = 60;
/** Small steps keep core responsive: each one is a single, synchronous query. */
const CHUNK_DAYS = 10;

interface DayPickerProps {
  api: ApiClient;
  /** Local midnights. */
  selected: number;
  today: number;
  onPick: (day: number) => void;
}

/** The current date; opens a calendar of the past 60 days, marking days with activity. */
export function DayPicker({ api, selected, today, onPick }: DayPickerProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      // Otherwise the same key press would also hide the window.
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-body font-bold whitespace-nowrap hover:bg-page focus-visible:outline-2 focus-visible:outline-accent"
      >
        <CalendarDays size={18} strokeWidth={2} aria-hidden className="text-ink-muted" />
        {formatShortDate(selected)}
      </button>
      {open && (
        <Calendar
          api={api}
          selected={selected}
          today={today}
          onPick={(day) => {
            setOpen(false);
            trigger.current?.focus();
            onPick(day);
          }}
        />
      )}
    </div>
  );
}

function Calendar({ api, selected, today, onPick }: DayPickerProps) {
  const { active, error, done } = useActiveDays(api, today);
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
  const leading = weekdayIndex(days[0] ?? today);

  return (
    <div
      role="dialog"
      aria-label="Pick a day"
      data-shortcuts="off"
      className="absolute top-full left-1/2 z-10 mt-2 w-[340px] -translate-x-1/2 rounded-card border border-border bg-surface p-4 shadow-[0_8px_24px_rgba(20,24,38,0.12)]"
    >
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekdayNames().map((name) => (
          <span key={name} className="pb-1 text-meta text-ink-muted">
            {name}
          </span>
        ))}
        {days.map((day, index) => {
          const ms = active.get(day);
          const label = `${formatDate(day)}${ms === undefined ? "" : `, ${ms === 0 ? "nothing recorded" : `${formatDuration(ms)} active`}`}`;
          return (
            <button
              key={day}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={day === selected}
              onClick={() => onPick(day)}
              style={index === 0 ? { gridColumnStart: leading + 1 } : undefined}
              className={`relative rounded-[8px] py-1.5 text-body tabular-nums focus-visible:outline-2 focus-visible:outline-accent ${
                day === selected
                  ? "bg-accent font-bold text-white"
                  : ms !== undefined && ms > 0
                    ? "font-semibold hover:bg-page"
                    : "text-ink-muted hover:bg-page"
              }`}
            >
              {/* Names the month where it starts, and on the first day shown. */}
              {(index === 0 || new Date(day).getDate() === 1) && (
                <span aria-hidden className="absolute inset-x-0 -top-1 text-[9px] font-semibold">
                  {formatMonth(day)}
                </span>
              )}
              {new Date(day).getDate()}
              {ms !== undefined && ms > 0 && (
                <span
                  aria-hidden
                  className={`absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full ${day === selected ? "bg-white" : "bg-accent"}`}
                />
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-meta text-ink-muted" aria-live="polite">
        {error !== null
          ? `Could not check which days have data: ${error.message}`
          : done
            ? "A dot marks days with recorded activity."
            : "Checking which days have data…"}
      </p>
    </div>
  );
}

/** Active ms by local midnight, filled in 10 days at a time, newest first. */
function useActiveDays(api: ApiClient, today: number) {
  const [active, setActive] = useState<ReadonlyMap<number, number>>(new Map());
  const [error, setError] = useState<Error | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let stopped = false;
    const isStopped = (): boolean => stopped;
    const load = async (): Promise<void> => {
      for (let loaded = 0; loaded < DAYS; loaded += CHUNK_DAYS) {
        const boundaries = Array.from({ length: CHUNK_DAYS + 1 }, (_, i) =>
          addDays(today, 1 - loaded - CHUNK_DAYS + i),
        );
        const { intervals } = await api.fetchRollups(boundaries);
        if (isStopped()) return;
        setActive((before) => {
          const next = new Map(before);
          for (const { from, activeMs } of intervals) next.set(from, activeMs);
          return next;
        });
      }
      setDone(true);
    };
    load().catch((cause: unknown) => {
      if (!isStopped()) setError(cause instanceof Error ? cause : new Error(String(cause)));
    });
    return () => {
      stopped = true;
    };
  }, [api, today]);

  return { active, error, done };
}
