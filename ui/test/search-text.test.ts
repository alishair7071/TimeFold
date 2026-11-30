import { describe, expect, it } from "vitest";
import { queryState, splitAtMatches } from "../src/search-text";

describe("queryState", () => {
  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ['"', "empty"],
    ["ab", "too-short"],
    ["a b c", "too-short"],
    ["日本", "too-short"],
    ["😀😀", "too-short"],
    ["abc", "ready"],
    ["go to market", "ready"],
    ['"a b"', "ready"],
    ['"ab" cd ef', "too-short"],
    ["日本語", "ready"],
  ])("%j is %s", (query, state) => {
    expect(queryState(query)).toBe(state);
  });
});

describe("splitAtMatches", () => {
  const joined = (text: string, matches: [number, number][]) =>
    splitAtMatches(text, matches)
      .map((part) => (part.isMatch ? `[${part.text}]` : part.text))
      .join("");

  it("splits around matches and loses nothing", () => {
    expect(joined("the invoice is due", [[4, 11]])).toBe("the [invoice] is due");
    expect(
      joined("aXbX", [
        [1, 2],
        [3, 4],
      ]),
    ).toBe("a[X]b[X]");
    expect(joined("plain", [])).toBe("plain");
  });

  it("copes with overlapping, unordered and out-of-range matches", () => {
    expect(
      joined("abcdef", [
        [2, 5],
        [0, 3],
      ]),
    ).toBe("[abc][de]f");
    expect(
      joined("abc", [
        [2, 99],
        [50, 60],
        [1, 1],
      ]),
    ).toBe("ab[c]");
  });
});
