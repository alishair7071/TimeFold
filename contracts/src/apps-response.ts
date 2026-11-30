import { z } from "zod";

/** How far back `GET /v1/apps` looks. */
export const APPS_LOOKBACK_MS = 90 * 24 * 60 * 60 * 1000;

/** Body of `GET /v1/apps`: the apps used lately, most used first. */
export const AppsResponse = z.strictObject({
  apps: z.array(z.strictObject({ app: z.string(), activeMs: z.int().nonnegative() })),
});
export type AppsResponse = z.infer<typeof AppsResponse>;
