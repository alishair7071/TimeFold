/**
 * Keyset cursors: a position (a timestamp) plus a row id to break ties.
 *
 * Cursors are opaque strings to clients so the encoding can change without an
 * API version bump. Today it is base64url("<position>:<id>").
 */
export interface CursorKey {
  position: number;
  id: number;
}

export function encodeCursor(key: CursorKey): string {
  return Buffer.from(`${String(key.position)}:${String(key.id)}`).toString("base64url");
}

/** Returns null for anything that isn't a cursor this server issued. */
export function decodeCursor(raw: string): CursorKey | null {
  const match = /^(\d{1,16}):(\d{1,16})$/.exec(Buffer.from(raw, "base64url").toString("utf8"));
  if (match?.[1] === undefined || match[2] === undefined) return null;
  return { position: Number(match[1]), id: Number(match[2]) };
}
