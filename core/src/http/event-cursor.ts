import type { EventCursor } from "@timefold/storage";

/**
 * Cursors are opaque strings to clients so the encoding can change without an
 * API version bump. Today it is base64url("<ts>:<id>").
 */
export function encodeCursor(cursor: EventCursor): string {
  return Buffer.from(`${String(cursor.ts)}:${String(cursor.id)}`).toString("base64url");
}

/** Returns null for anything that isn't a cursor this server issued. */
export function decodeCursor(raw: string): EventCursor | null {
  const match = /^(\d{1,16}):(\d{1,16})$/.exec(Buffer.from(raw, "base64url").toString("utf8"));
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { ts: Number(match[1]), id: Number(match[2]) };
}
