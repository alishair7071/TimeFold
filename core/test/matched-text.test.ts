import { describe, expect, it } from "vitest";
import { toMatchedText, toSnippet } from "../src/matched-text.js";

const mark = (text: string) => text.replaceAll("[", "\u0002").replaceAll("]", "\u0003");
const shown = ({ text, matches }: { text: string; matches: [number, number][] }) =>
  matches.map(([from, to]) => text.slice(from, to));

describe("toMatchedText", () => {
  it("turns marks into offsets", () => {
    const result = toMatchedText(mark("The [invoice] is an [invoice]"));
    expect(result.text).toBe("The invoice is an invoice");
    expect(shown(result)).toEqual(["invoice", "invoice"]);
    expect(toMatchedText("plain")).toEqual({ text: "plain", matches: [] });
  });

  it("counts offsets as JavaScript strings do", () => {
    expect(shown(toMatchedText(mark("😀 [match] 😀")))).toEqual(["match"]);
  });
});

describe("toSnippet", () => {
  it("returns short text whole, on one line", () => {
    const snippet = toSnippet(toMatchedText(mark("first\nline [hit]\nend")));
    expect(snippet.text).toBe("first line hit end");
    expect(shown(snippet)).toEqual(["hit"]);
  });

  it("cuts between words around the match, with ellipses", () => {
    const filler = "word ".repeat(100);
    const snippet = toSnippet(toMatchedText(mark(`${filler}the [needle] here ${filler}`)));
    expect(snippet.text.length).toBeLessThan(190);
    expect(snippet.text).toMatch(/^…word .* word…$/);
    expect(shown(snippet)).toEqual(["needle"]);
  });

  it("picks the place with the most matches", () => {
    const gap = "x ".repeat(300);
    const snippet = toSnippet(toMatchedText(mark(`[one] ${gap}[two] and [two] and [two]`)));
    expect(shown(snippet)).toEqual(["two", "two", "two"]);
  });

  it("never splits an emoji, and copes with one endless word", () => {
    const snippet = toSnippet(toMatchedText(mark(`[a]${"😀".repeat(300)}`)));
    expect(snippet.text.isWellFormed()).toBe(true);
  });
});
