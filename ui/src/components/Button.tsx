import type { ReactNode } from "react";

type ButtonTone = "primary" | "plain" | "danger";

const TONE: Record<ButtonTone, string> = {
  primary: "border-accent bg-accent text-white hover:border-accent-ink hover:bg-accent-ink",
  plain: "border-border bg-surface text-ink-secondary hover:bg-page hover:text-ink",
  danger: "border-danger-border bg-danger-soft text-danger-ink hover:brightness-97",
};

interface ButtonProps {
  children: ReactNode;
  onClick: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
}

export function Button({ children, onClick, tone = "plain", disabled = false }: ButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-control border px-4 py-2.5 text-body font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${TONE[tone]}`}
    >
      {children}
    </button>
  );
}
