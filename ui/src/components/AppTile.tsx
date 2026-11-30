import type { AppRef } from "@timefold/contracts";
import { EyeOff } from "lucide-react";
import { identifyApp, type AppTone } from "../app-identity";
import { useAppIcon } from "../use-app-icon";

const TONE: Record<AppTone, string> = {
  vscode: "bg-app-vscode-soft text-app-vscode-ink",
  chrome: "bg-app-chrome-soft text-app-chrome-ink",
  slack: "bg-app-slack-soft text-app-slack-ink",
  word: "bg-app-word-soft text-app-word-ink",
  other: "bg-app-other-soft text-app-other-ink",
};

const SIZE = {
  sm: { box: "size-6 rounded-[7px] text-[10px]", icon: "size-[18px]" },
  md: { box: "size-10 rounded-tile text-[14px]", icon: "size-7" },
} as const;

/**
 * The app's own logo on a quiet square. Its initials while the logo loads, and
 * for programs that have none. Decorative: the app's name is always next to it.
 */
export function AppTile({ app, size = "md" }: { app: AppRef; size?: keyof typeof SIZE }) {
  const icon = useAppIcon(app.app);
  const { box, icon: iconSize } = SIZE[size];
  if (icon !== null) {
    return (
      <span
        aria-hidden
        className={`grid shrink-0 place-items-center ${box} ${icon.isLight ? "bg-ink-secondary" : "bg-page"}`}
      >
        <img src={icon.url} alt="" draggable={false} className={`${iconSize} object-contain`} />
      </span>
    );
  }
  const { initials, tone } = identifyApp(app);
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center font-bold ${box} ${TONE[tone]}`}>
      {app.excluded ? <EyeOff size={size === "sm" ? 13 : 18} strokeWidth={2} /> : initials}
    </span>
  );
}
