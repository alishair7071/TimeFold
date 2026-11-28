import { z } from "zod";
import { FocusEvent } from "./focus-event.js";

/**
 * An event as it comes back out of storage and over the HTTP API.
 *
 * Same fields as the capture event, minus the wire-protocol version `v` (which
 * describes the capture stream, not the data), plus the row `id`.
 */
const StoredFocusEvent = FocusEvent.omit({ v: true }).extend({ id: z.int().positive() });

export const StoredEvent = z.discriminatedUnion("type", [StoredFocusEvent]);
export type StoredEvent = z.infer<typeof StoredEvent>;
