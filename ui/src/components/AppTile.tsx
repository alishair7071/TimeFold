import type { AppTone } from "../app-identity";

const TONE: Record<AppTone, string> = {
  vscode: "bg-app-vscode-soft text-app-vscode-ink",
  chrome: "bg-app-chrome-soft text-app-chrome-ink",
  slack: "bg-app-slack-soft text-app-slack-ink",
  word: "bg-app-word-soft text-app-word-ink",
  other: "bg-app-other-soft text-app-other-ink",
};

const SIZE = {
  sm: "size-7 rounded-[8px] text-[11px]",
  md: "size-10 rounded-tile text-[14px]",
} as const;

/** The coloured square with an app's initials ("VS", "Ch"). */
export function AppTile({
  initials,
  tone,
  size = "md",
}: {
  initials: string;
  tone: AppTone;
  size?: keyof typeof SIZE;
}) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center font-bold ${SIZE[size]} ${TONE[tone]}`}
    >
      {initials}
    </span>
  );
}
