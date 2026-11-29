import { z } from "zod";

/**
 * Query string of `GET /v1/app-icon`. `app` is an executable file name as it
 * appears in events. A name, never a path: core looks up where that program
 * was seen running, so a client can't make it read arbitrary files.
 *
 * The response is a PNG (200), or empty (204) if the app has no icon.
 */
export const AppIconQuery = z.strictObject({ app: z.string().min(1).max(260) });
export type AppIconQuery = z.infer<typeof AppIconQuery>;
