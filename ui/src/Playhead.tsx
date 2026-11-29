import { useEffect, useRef } from "react";
import { formatClock, formatTime, type TimeRange } from "./local-time";
import { percentOf } from "./timeline-layout";

interface PlayheadProps {
  ts: number;
  range: TimeRange;
  onMove: (ts: number) => void;
}

/**
 * The vertical line and its time bubble, over the lanes. Only the bubble and a
 * strip around the line take the pointer, so blocks underneath stay clickable.
 */
export function Playhead({ ts, range, onMove }: PlayheadProps) {
  const track = useRef<HTMLDivElement>(null);
  const frame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const moveTo = (clientX: number): void => {
    // Pointers report faster than the screen draws; keep one move per frame.
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const box = track.current?.getBoundingClientRect();
      if (box === undefined || box.width === 0) return;
      const share = Math.min(Math.max((clientX - box.left) / box.width, 0), 1);
      // The range's end belongs to the next hour, so stop 1 ms before it.
      onMove(Math.min(Math.round(range.from + share * (range.to - range.from)), range.to - 1));
    });
  };

  return (
    <div ref={track} className="pointer-events-none absolute inset-y-0 right-0 left-[180px]">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Playhead. Left and right arrows step between sessions"
        aria-valuemin={range.from}
        aria-valuemax={range.to}
        aria-valuenow={ts}
        aria-valuetext={formatTime(ts)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) moveTo(event.clientX);
        }}
        className="pointer-events-auto absolute inset-y-0 w-3 -translate-x-1/2 cursor-ew-resize touch-none rounded-[4px] outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
        style={{ left: `${String(percentOf(range, ts))}%` }}
      >
        <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-accent-ink" />
        <span className="absolute top-0 left-1/2 -translate-x-1/2 rounded-[6px] bg-accent px-2.5 py-0.5 text-meta font-bold text-white tabular-nums select-none">
          {formatClock(ts)}
        </span>
      </div>
    </div>
  );
}
