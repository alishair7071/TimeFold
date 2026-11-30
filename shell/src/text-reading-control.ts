import { TextReading, type CoreHandshake } from "@timefold/contracts";
import type { ShellLogger } from "./shell-logger";

export interface TextReadingControl {
  readonly paused: boolean;
  /** Resolves to the state afterwards, which is the old one if core said no. */
  set(paused: boolean): Promise<boolean>;
}

/** The tray's "Pause reading text", which core keeps. A pause outlives restarts. */
export async function createTextReadingControl(
  { apiBaseUrl, token }: Pick<CoreHandshake, "apiBaseUrl" | "token">,
  log: ShellLogger,
): Promise<TextReadingControl> {
  const url = `${apiBaseUrl}/v1/text-reading`;
  const request = async (init: RequestInit = {}): Promise<boolean> => {
    const response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    if (!response.ok) throw new Error(`/v1/text-reading: HTTP ${String(response.status)}`);
    return TextReading.parse(await response.json()).paused;
  };

  let paused = await request();
  return {
    get paused() {
      return paused;
    },
    set: async (next) => {
      try {
        paused = await request({ method: "POST", body: JSON.stringify({ paused: next }) });
      } catch (error) {
        // The menu shows the state core really has, so nobody believes a pause
        // that didn't happen.
        log.error("could not switch text reading", { error: String(error) });
      }
      return paused;
    },
  };
}
