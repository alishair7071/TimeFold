import type { MatchedText } from "@timefold/contracts";
import { splitAtMatches } from "../search-text";

/** Text with its matches marked. Plain text throughout: nothing captured is ever HTML. */
export function HighlightedText({ value }: { value: MatchedText }) {
  return splitAtMatches(value.text, value.matches).map(({ text, isMatch }, index) =>
    isMatch ? (
      <mark key={index} className="rounded-[4px] bg-highlight px-0.5 text-highlight-ink">
        {text}
      </mark>
    ) : (
      <span key={index}>{text}</span>
    ),
  );
}
