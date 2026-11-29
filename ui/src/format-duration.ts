const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * "6h 24m", "41m", "<1m". Rounded down to the minute: the design shows minutes,
 * and rounding up would show time that wasn't spent.
 */
export function formatDuration(ms: number): string {
  if (ms < MINUTE) return "<1m";
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (hours === 0) return `${String(minutes)}m`;
  return `${String(hours)}h ${String(minutes).padStart(2, "0")}m`;
}

/** "+38m", "−1h 05m". The minus is a real minus sign, as typeset in the design. */
export function formatDurationDelta(ms: number): string {
  return `${ms < 0 ? "−" : "+"}${formatDuration(Math.abs(ms))}`;
}
