import { z } from "zod";

/**
 * Whose time something is. `excluded` is a private app: you asked TimeFold not
 * to record it, so there is time but no name. `app: null` without `excluded` is
 * a different thing: Windows wouldn't say which program it was.
 */
export const appRefShape = {
  /** Executable file name. Always null when `excluded`. */
  app: z.string().nullable(),
  excluded: z.boolean(),
};

export const AppRef = z.strictObject(appRefShape);
export type AppRef = z.infer<typeof AppRef>;

/** One string per app, for maps and lists. Never shown. */
export function appKey({ app, excluded }: AppRef): string {
  if (excluded) return "private";
  return app === null ? "unknown" : `app:${app}`;
}
