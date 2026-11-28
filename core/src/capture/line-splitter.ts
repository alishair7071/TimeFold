import { StringDecoder } from "node:string_decoder";

/** A line longer than this without a newline is garbage, not an event. */
const MAX_LINE_BYTES = 1024 * 1024;

export interface SplitResult {
  /** Complete lines, newline and any trailing "\r" removed. May include "". */
  lines: string[];
  /** Bytes discarded because a line exceeded the maximum length. */
  droppedBytes: number;
}

/**
 * Turns arbitrary stdout chunks into complete lines.
 *
 * A pipe delivers bytes in whatever chunks the OS likes: one chunk can hold
 * three lines and the start of a fourth, and a multi-byte UTF-8 character (an
 * emoji in a window title) can be split across two chunks. StringDecoder holds
 * back incomplete characters; the buffer holds back incomplete lines.
 */
export class LineSplitter {
  readonly #decoder = new StringDecoder("utf8");
  #partial = "";

  push(chunk: Buffer): SplitResult {
    const text = this.#partial + this.#decoder.write(chunk);
    const pieces = text.split("\n");
    // The last piece is whatever followed the final newline: incomplete.
    this.#partial = pieces.pop() ?? "";

    let droppedBytes = 0;
    if (Buffer.byteLength(this.#partial) > MAX_LINE_BYTES) {
      droppedBytes = Buffer.byteLength(this.#partial);
      this.#partial = "";
    }

    return { lines: pieces.map(stripCarriageReturn), droppedBytes };
  }

  /** Call when the stream ends. Returns an unterminated trailing line, if any. */
  end(): string | null {
    const rest = this.#partial + this.#decoder.end();
    this.#partial = "";
    return rest === "" ? null : stripCarriageReturn(rest);
  }
}

function stripCarriageReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}
