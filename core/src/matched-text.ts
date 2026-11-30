import type { MatchedText } from "@timefold/contracts";
import { MARK_END, MARK_START } from "@timefold/storage";

/** Text with match marks, as plain text plus offsets. */
export function toMatchedText(marked: string): MatchedText {
  let text = "";
  const matches: [number, number][] = [];
  let start: number | null = null;
  for (const part of marked.split(new RegExp(`([${MARK_START}${MARK_END}])`))) {
    if (part === MARK_START) {
      start = text.length;
    } else if (part === MARK_END) {
      if (start !== null && text.length > start) matches.push([start, text.length]);
      start = null;
    } else {
      text += part;
    }
  }
  return { text, matches };
}

const SNIPPET_CHARS = 180;
/** How far to look for a space, so a snippet starts and ends between words. */
const WORD_SLACK = 20;

/**
 * The part of a text around its matches, about 180 characters.
 *
 * FTS5's own snippet() is limited to 64 tokens, and with the trigram tokenizer
 * a token is one character step: at most about 69 characters, cut mid-word.
 */
export function toSnippet({ text, matches }: MatchedText): MatchedText {
  const oneLine = text.replace(/\s/g, " "); // same length, so offsets hold
  const focus = densest(matches);
  let start = Math.max(0, (focus?.[0] ?? 0) - Math.floor(SNIPPET_CHARS / 3));
  if (start > 0) {
    const space = oneLine.indexOf(" ", start);
    if (space !== -1 && space - start <= WORD_SLACK) start = space + 1;
  }
  let end = Math.min(oneLine.length, start + SNIPPET_CHARS);
  if (end < oneLine.length) {
    const space = oneLine.lastIndexOf(" ", end);
    if (end - space <= WORD_SLACK) end = space;
  }
  // Never half of a surrogate pair.
  if (isLowSurrogate(oneLine, start)) start += 1;
  if (isLowSurrogate(oneLine, end)) end -= 1;

  const prefix = start > 0 ? "…" : "";
  const suffix = end < oneLine.length ? "…" : "";
  return {
    text: prefix + oneLine.slice(start, end) + suffix,
    matches: matches
      .filter(([from, to]) => to > start && from < end)
      .map(([from, to]): [number, number] => [
        Math.max(from, start) - start + prefix.length,
        Math.min(to, end) - start + prefix.length,
      ]),
  };
}

/** The match with the most other matches close after it. */
function densest(matches: MatchedText["matches"]): [number, number] | undefined {
  let best: { match: [number, number]; count: number } | null = null;
  let last = 0;
  for (const [i, match] of matches.entries()) {
    while (last < matches.length && (matches[last]?.[1] ?? 0) - match[0] <= SNIPPET_CHARS / 2) {
      last += 1;
    }
    const count = last - i;
    if (count > (best?.count ?? 0)) best = { match, count };
  }
  return best?.match ?? matches[0];
}

function isLowSurrogate(text: string, index: number): boolean {
  const code = text.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
}
