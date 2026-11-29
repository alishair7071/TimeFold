import { z } from "zod";
import { EpochMs } from "./epoch-ms.js";

/**
 * Data of a `changed` message on `GET /v1/stream`: events dated between `from`
 * and `to` (both inclusive) were just stored.
 *
 * It says only that something changed. The UI re-fetches what it shows instead
 * of patching its state, so there is one way to compute what is on screen.
 */
export const StreamChanged = z.strictObject({ from: EpochMs, to: EpochMs });
export type StreamChanged = z.infer<typeof StreamChanged>;
