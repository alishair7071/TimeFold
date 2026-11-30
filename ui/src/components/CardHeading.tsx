import type { LucideIcon } from "lucide-react";

const TONE = {
  success: "bg-success-soft text-success-ink",
  accent: "bg-accent-soft text-accent",
  danger: "bg-danger-soft text-danger-ink",
} as const;

/** A settings card's icon, title and one line of explanation. */
export function CardHeading({
  icon: Icon,
  tone,
  title,
  hint,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONE;
  title: string;
  hint: string;
}) {
  return (
    <div className="flex items-center gap-4">
      <span className={`grid size-11 place-items-center rounded-control ${TONE[tone]}`}>
        <Icon size={18} strokeWidth={2} aria-hidden />
      </span>
      <div>
        <h2 className="text-card-title">{title}</h2>
        <p className="text-body text-ink-muted">{hint}</p>
      </div>
    </div>
  );
}
