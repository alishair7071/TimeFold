import { describe, expect, it } from "vitest";
import { LineSplitter } from "../src/capture/line-splitter.js";

const bytes = (text: string): Buffer => Buffer.from(text, "utf8");

describe("LineSplitter", () => {
  it("splits several lines arriving in one chunk", () => {
    const splitter = new LineSplitter();
    expect(splitter.push(bytes("a\nb\nc\n")).lines).toEqual(["a", "b", "c"]);
  });

  it("holds a partial line until its newline arrives", () => {
    const splitter = new LineSplitter();
    expect(splitter.push(bytes('{"v":1,')).lines).toEqual([]);
    expect(splitter.push(bytes('"type":"focus"}\n{"nex')).lines).toEqual([
      '{"v":1,"type":"focus"}',
    ]);
    expect(splitter.push(bytes('t":1}\n')).lines).toEqual(['{"next":1}']);
  });

  it("reassembles a multi-byte character split across chunks", () => {
    const splitter = new LineSplitter();
    const encoded = bytes("title 🦊\n");
    const cut = encoded.indexOf(0xf0) + 2; // inside the 4-byte emoji
    expect(splitter.push(encoded.subarray(0, cut)).lines).toEqual([]);
    expect(splitter.push(encoded.subarray(cut)).lines).toEqual(["title 🦊"]);
  });

  it("strips Windows CRLF line endings", () => {
    const splitter = new LineSplitter();
    expect(splitter.push(bytes("a\r\nb\r\n")).lines).toEqual(["a", "b"]);
  });

  it("passes blank lines through for the parser to ignore", () => {
    const splitter = new LineSplitter();
    expect(splitter.push(bytes("\n\na\n")).lines).toEqual(["", "", "a"]);
  });

  it("drops an absurdly long line instead of buffering forever", () => {
    const splitter = new LineSplitter();
    const result = splitter.push(Buffer.alloc(2 * 1024 * 1024, "x"));
    expect(result.lines).toEqual([]);
    expect(result.droppedBytes).toBe(2 * 1024 * 1024);
    expect(splitter.push(bytes("ok\n")).lines).toEqual(["ok"]);
  });

  it("returns an unterminated trailing line on end", () => {
    const splitter = new LineSplitter();
    splitter.push(bytes("done\nhalf"));
    expect(splitter.end()).toBe("half");
    expect(splitter.end()).toBeNull();
  });
});
