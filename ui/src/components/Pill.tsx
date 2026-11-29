import type { ReactNode } from "react";
import type { AppTone } from "../app-identity";

/** Status tones, plus one per app so a session's duration pill wears its app's colour. */
export type PillTone = "accent" | "success" | "danger" | "neutral" | AppTone;

const TONE: Record<PillTone, string> = {
  accent: "bg-accent-soft text-accent-ink",
  success: "bg-success-soft text-success-ink",
  danger: "bg-danger-soft text-danger-ink",
  neutral: "bg-page text-ink-secondary",
  vscode: "bg-app-vscode-soft text-app-vscode-ink",
  chrome: "bg-app-chrome-soft text-app-chrome-ink",
  slack: "bg-app-slack-soft text-app-slack-ink",
  word: "bg-app-word-soft text-app-word-ink",
  other: "bg-app-other-soft text-app-other-ink",
};

/** A small rounded label: durations, counts, "Always on". */
export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: PillTone }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-meta font-semibold whitespace-nowrap ${TONE[tone]}`}
    >
      {children}
    </span>
  );
}
