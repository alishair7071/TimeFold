import { MIN_SEARCH_CHARS } from "@timefold/contracts";

export type QueryState = "empty" | "too-short" | "ready";

/**
 * Whether there is anything to search for. Core decides the same and answers
 * 400 otherwise; this only saves asking while you type the first letters.
 */
export function queryState(query: string): QueryState {
  // Split as core does: "quoted phrases" whole, everything else by word.
  const terms = [...query.matchAll(/"([^"]*)(?:"|$)|([^\s"]+)/g)]
    .map(([, phrase, word]) => (phrase ?? word ?? "").trim())
    .filter((term) => term !== "");
  if (terms.length === 0) return "empty";
  const longest = Math.max(...terms.map((term) => Array.from(term).length));
  return longest < MIN_SEARCH_CHARS ? "too-short" : "ready";
}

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
