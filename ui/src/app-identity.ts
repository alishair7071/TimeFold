import type { AppRef } from "@timefold/contracts";

export type AppTone = "vscode" | "chrome" | "slack" | "word" | "other";

export interface AppIdentity {
  name: string;
  initials: string;
  tone: AppTone;
}

/**
 * Apps the design gives a name and colour, keyed by executable file name in
 * lower case. Everything else shows its exe name in neutral grey.
 *
 * Phase 1 only knows the executable path. Reading the real product name from
 * the exe's version resource ("Visual Studio Code") belongs in capture, later.
 */
const KNOWN_APPS: Record<string, AppIdentity> = {
  "code.exe": { name: "VS Code", initials: "VS", tone: "vscode" },
  "chrome.exe": { name: "Chrome", initials: "Ch", tone: "chrome" },
  "slack.exe": { name: "Slack", initials: "Sl", tone: "slack" },
  "winword.exe": { name: "Word", initials: "W", tone: "word" },
};

/**
 * A focus event of an app you excluded, in the event log. Nowhere else: it
 * starts no session, so it reaches no list, lane or total.
 */
export const EXCLUDED_APP: AppIdentity = { name: "Not recorded", initials: "", tone: "other" };

/** Capture couldn't read the process's path (rare: see capture's README). */
const UNKNOWN_APP: AppIdentity = { name: "Unknown app", initials: "?", tone: "other" };

/** An app known by its file name, e.g. from a search result. */
export function namedApp(app: string | null): AppRef {
  return { app };
}

export function identifyApp({ app }: AppRef): AppIdentity {
  if (app === null) return UNKNOWN_APP;

  // Windows paths, so split on both separators.
  const file = app.split(/[\\/]/).pop() ?? app;
  const known = KNOWN_APPS[file.toLowerCase()];
  if (known !== undefined) return known;

  const name = file.replace(/\.exe$/i, "");
  const initials = name.slice(0, 1).toUpperCase() + name.slice(1, 2).toLowerCase();
  return { name, initials: initials === "" ? "?" : initials, tone: "other" };
}
