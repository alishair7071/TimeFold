import { z } from "zod";
import { ExcludedApp } from "./settings.js";

const MAX_RECENT_MS = 24 * 60 * 60 * 1000;

/** Body of `POST /v1/history/delete`. Answered once nothing of it can be seen any more. */
export const HistoryDeletion = z.discriminatedUnion("kind", [
  /** The last `ms` milliseconds. */
  z.strictObject({ kind: z.literal("recent"), ms: z.int().positive().max(MAX_RECENT_MS) }),
  /** One excluded app's name, titles, text and time. A gap is left where it was. */
  z.strictObject({ kind: z.literal("app"), exe: ExcludedApp.shape.exe }),
  z.strictObject({ kind: z.literal("everything") }),
]);
export type HistoryDeletion = z.infer<typeof HistoryDeletion>;

export const HistoryDeletionResponse = z.strictObject({ deleted: z.literal(true) });
export type HistoryDeletionResponse = z.infer<typeof HistoryDeletionResponse>;
