import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteEventStore } from "@timefold/storage";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSearch } from "../src/search-query-parser.js";

describe("parseSearch", () => {
  it.each([
    ["invoice", '"invoice"', "", []],
    ["  invoice   template ", '"invoice" "template"', "", []],
    ['"invoice template"', '"invoice template"', "", []],
    ['find "net 30" terms', '"find" "net 30" "terms"', "", []],
    ["go to market", '"market"', "", ["go", "to"]],
    ['"unfinished phrase', '"unfinished phrase"', "", []],
    ["日本語", '"日本語"', "", []],
    // Too short for the index: scanned for instead, longest word first.
    ["a", null, "a", []],
    ["ab", null, "ab", []],
    ["日本", null, "日本", []],
    ["x ab", null, "ab", ["x"]],
    // Nothing typed: the scan has no text, so it matches everything.
    ["", null, "", []],
  ])("%j becomes %j", (raw, match, scan, ignoredTerms) => {
    expect(parseSearch(raw)).toEqual({ match, scan, ignoredTerms });
  });
});

/*
 * Hostile input, run against a real FTS5 table: no input may ever be an error,
 * or reach FTS5 as syntax.
 */
describe("hostile input", () => {
  let dir: string;
  let store: SqliteEventStore;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "timefold-hostile-"));
    store = new SqliteEventStore(join(dir, "t.db"));
    store.insertBatch([
      {
        ...{ v: 1, type: "focus", ts: 1_000, pid: 1, app: "a.exe", exe_path: null },
        ...{ title: "apple pie", excluded: false },
      },
      {
        ...{ v: 1, type: "focus", ts: 9_000, pid: 1, app: "b.exe", exe_path: null },
        ...{ title: "banana", excluded: false },
      },
    ]);
  });
  afterAll(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  // Both paths: what the index can't serve reaches LIKE, where the user's own
  // wildcards and escape characters must mean nothing either.
  const run = (raw: string) => {
    const { match, scan } = parseSearch(raw);
    const where = { from: 0, to: 99_999, limit: 10, offset: 0 };
    return match === null
      ? store.browse({ ...where, contains: scan }).hits
      : store.search({ ...where, match }).hits;
  };

  const pieces = [
    '"',
    '""',
    '"""',
    "AND",
    "OR",
    "NOT",
    "NEAR(",
    "NEAR(a b, 2)",
    "*",
    "-",
    "--",
    "+",
    "^",
    "(",
    ")",
    "{",
    "}",
    ":",
    "title:",
    "title:apple",
    "- title : x",
    "search_index",
    "'",
    "';--",
    "%",
    "_",
    "\\",
    "\u0000",
    "\u0000abc",
    "\u0002\u0003",
    "\ud800",
    "\udfffabc",
    "😀😀😀",
    "👩‍👩‍👧‍👦",
    "‮abc",
    "a".repeat(200),
    "\n\t",
    "apple*",
    "apple AND",
    '"apple',
    'apple"pie',
    "apple^2",
    "app OR ban",
  ];

  it.each(pieces)("%j is not an error", (raw) => {
    expect(() => run(raw)).not.toThrow();
  });

  it("no pair of hostile pieces is an error either", { timeout: 60_000 }, () => {
    for (const a of pieces) {
      for (const b of pieces) {
        expect(() => run(`${a} ${b}`)).not.toThrow();
        expect(() => run(a + b)).not.toThrow();
      }
    }
  });

  it("operators are plain words, not operators", () => {
    expect(run("apple")).toHaveLength(1);
    // A scan's wildcards are plain characters too.
    expect(run("%")).toHaveLength(0);
    expect(run("_")).toHaveLength(0);
    expect(run("~")).toHaveLength(0);
    expect(run("an")).toHaveLength(1);
    expect(run("apple OR banana")).toHaveLength(0);
    expect(run("apple NOT banana")).toHaveLength(0);
    expect(run("app*")).toHaveLength(0);
    expect(run("title:apple")).toHaveLength(0);
  });
});
