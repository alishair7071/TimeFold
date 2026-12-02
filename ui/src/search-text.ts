/**
 * Every query is searched for, the empty one included: it answers with the
 * newest moments. So there is nothing to decide before asking core.
 */

export interface TextPart {
  text: string;
  isMatch: boolean;
}

/** Splits text at its matches, for highlighting. Copes with overlaps and bad offsets. */
export function splitAtMatches(
  text: string,
  matches: readonly (readonly [number, number])[],
): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const [from, to] of [...matches].sort((a, b) => a[0] - b[0])) {
    const start = Math.max(from, at);
    const end = Math.min(to, text.length);
    if (end <= start) continue;
    if (start > at) parts.push({ text: text.slice(at, start), isMatch: false });
    parts.push({ text: text.slice(start, end), isMatch: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), isMatch: false });
  return parts;
}
