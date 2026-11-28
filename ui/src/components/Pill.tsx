import type { ReactNode } from "react";

export type PillTone = "accent" | "success" | "danger" | "neutral";

const TONE: Record<PillTone, string> = {
  accent: "bg-accent-soft text-accent-ink",
  success: "bg-success-soft text-success-ink",
  danger: "bg-danger-soft text-danger-ink",
  neutral: "bg-page text-ink-secondary",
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
