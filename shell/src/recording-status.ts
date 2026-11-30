import type { StatusResponse } from "@timefold/contracts";
import type { CoreClient } from "./core-client";
import type { ShellLogger } from "./shell-logger";

const POLL_MS = 2_000;

/** Core's status, asked every two seconds and right after a change from the tray. */
export interface RecordingStatus {
  /** Null until core answered, and while it doesn't. */
  readonly current: StatusResponse | null;
  refresh(): Promise<void>;
  stop(): void;
}

export function watchRecordingStatus(
  client: Pick<CoreClient, "status">,
  onChange: (status: StatusResponse | null) => void,
  log: ShellLogger,
): RecordingStatus {
  let current: StatusResponse | null = null;
  let reachable = true;

  const refresh = async (): Promise<void> => {
    try {
      current = await client.status();
      reachable = true;
    } catch (error) {
      current = null;
      // Once, not every two seconds. That core is gone is reported by main.ts.
      if (reachable) log.warn("core does not answer", { error: String(error) });
      reachable = false;
    }
    onChange(current);
  };
  const timer = setInterval(() => void refresh(), POLL_MS);
  void refresh();

  return {
    get current() {
      return current;
    },
    refresh,
    stop: () => clearInterval(timer),
  };
}
