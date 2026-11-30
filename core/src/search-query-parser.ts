import { MIN_SEARCH_CHARS } from "@timefold/contracts";

/** Beyond this, more words only make the query slower. */
const MAX_TERMS = 12;

export interface ParsedSearch {
  /** A safe FTS5 query, or null if nothing is long enough to search for. */
  match: string | null;
  /** Words too short for the index, which is built on three-character pieces. */
  ignoredTerms: string[];
}

/**
 * What the user typed, as an FTS5 query that can't fail and can't mean anything
 * but "contains all of these".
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
  const ignoredTerms: string[] = [];
  for (const [, phrase, word] of clean.matchAll(/"([^"]*)(?:"|$)|([^\s"]+)/g)) {
    const term = (phrase ?? word ?? "").trim().replace(/\s+/g, " ");
    if (term === "") continue;
    // Code points, as the index counts: an emoji is one.
    if (Array.from(term).length < MIN_SEARCH_CHARS) ignoredTerms.push(term);
    else if (terms.length < MAX_TERMS) terms.push(`"${term}"`);
  }
  return { match: terms.length === 0 ? null : terms.join(" "), ignoredTerms };
}
