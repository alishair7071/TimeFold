/**
 * Caps `to` at the current time.
 *
 * The session that is still open ends at `to`, so a `to` in the future would
 * count time that hasn't happened yet. This is the only adjustment core makes
 * to a range: what "today" means is the UI's decision, sent as UTC.
 */
export function capRangeAtNow(range: { from: number; to: number }, now: number) {
  const to = Math.min(range.to, now);
  return { from: range.from, to: Math.max(to, range.from) };
}
