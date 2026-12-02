import { z } from "zod";

/**
 * Whose time something is. `app: null` means Windows wouldn't say which
 * program it was.
 *
 * An app you excluded never appears here at all: its focus events are stored
 * naming nothing and start no session, so it has no time, no name and no
 * place in any list. See storage/src/session-queries.ts.
 */
export const appRefShape = {
  /** Executable file name. */
  app: z.string().nullable(),
};

export const AppRef = z.strictObject(appRefShape);
export type AppRef = z.infer<typeof AppRef>;

/** One string per app, for maps and lists. Never shown. */
export function appKey({ app }: AppRef): string {
  return app === null ? "unknown" : `app:${app}`;
}
