import { INDEX_MIN_CHARS } from "@timefold/contracts";

/** Beyond this, more words only make the query slower. */
const MAX_TERMS = 12;

export interface ParsedSearch {
  /** A safe FTS5 query, or null when nothing typed is long enough for the index. */
  match: string | null;
  /**
   * What to scan for instead, when `match` is null: the longest short word, or
   * "" when nothing was typed, which means everything.
   */
  scan: string;
  /** Words left out of an indexed search for being too short for the index. */
  ignoredTerms: string[];
}

/**
 * What the user typed, as an FTS5 query that can't fail and can't mean anything
 * but "contains all of these".
 *
 * A word of one or two characters is shorter than the index can hold. Alone,
 * it becomes a scan (`scan`); next to a longer word, the longer word is
 * searched for and the short one is reported as ignored.
 *
 * FTS5 has its own query language (AND, NEAR, *, -, column:word, parentheses),
 * and a stray symbol in it is an error. So nothing typed ever reaches it as
 * syntax: every word becomes a quoted string, in which the only special
 * character is the quote itself, written twice.
 *
 * "Quoted text" is searched as one phrase. An unfinished quote reaches to the end,
 * which is what you see while still typing.
 */
export function parseSearch(raw: string): ParsedSearch {
  const clean = raw
    .toWellFormed() // lone surrogates can't be stored as UTF-8
    .normalize("NFC") // as captured text is
    // Control characters, including NUL, which would end the SQL string early.
    .replace(/\p{Cc}/gu, " ");

  const terms: string[] = [];
  const short: string[] = [];
  for (const [, phrase, word] of clean.matchAll(/"([^"]*)(?:"|$)|([^\s"]+)/g)) {
    const term = (phrase ?? word ?? "").trim().replace(/\s+/g, " ");
    if (term === "") continue;
    // Code points, as the index counts: an emoji is one.
    if (Array.from(term).length < INDEX_MIN_CHARS) short.push(term);
    else if (terms.length < MAX_TERMS) terms.push(`"${term}"`);
  }
  if (terms.length > 0) return { match: terms.join(" "), scan: "", ignoredTerms: short };

  // Nothing the index can serve. The longest short word is scanned for; with
  // none at all, the scan has no text and so matches everything.
  const longest = short.reduce((a, b) => (Array.from(b).length > Array.from(a).length ? b : a), "");
  return {
    match: null,
    scan: longest,
    ignoredTerms: short.filter((term) => term !== longest),
  };
}
