import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "./Card";

export type StatTone = "accent" | "chrome" | "slack" | "vscode";

const ICON_TONE: Record<StatTone, string> = {
  accent: "bg-accent-soft text-accent",
  chrome: "bg-app-chrome-soft text-app-chrome-ink",
  slack: "bg-app-slack-soft text-app-slack-ink",
  vscode: "bg-app-vscode-soft text-app-vscode-ink",
};

interface StatCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  tone: StatTone;
  /** The line under the number. Pass a `<span>` with a tone class to colour it. */
  detail: ReactNode;
}

/** A label, one big number and a line of context. (Home page, a later phase.) */
export function StatCard({ label, value, icon: Icon, tone, detail }: StatCardProps) {
  return (
    <Card className="px-8 py-7">
      <div className="flex items-start justify-between">
        <p className="text-[15px] text-ink-secondary">{label}</p>
        <span className={`grid size-9 place-items-center rounded-tile ${ICON_TONE[tone]}`}>
          <Icon size={18} strokeWidth={2} aria-hidden />
        </span>
      </div>
      <p className="mt-3 text-stat tabular-nums">{value}</p>
      <p className="mt-2 text-body text-ink-secondary">{detail}</p>
    </Card>
  );
}
