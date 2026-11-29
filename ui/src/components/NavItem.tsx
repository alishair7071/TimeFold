import type { LucideIcon } from "lucide-react";

interface NavItemProps {
  icon: LucideIcon;
  label: string;
  active: boolean;
  onSelect: () => void;
}

/** One sidebar entry. The active one gets the soft accent background. */
export function NavItem({ icon: Icon, label, active, onSelect }: NavItemProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active ? "page" : undefined}
      className={`flex w-full items-center gap-3.5 rounded-control px-4 py-3 text-left text-[15px] transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
        active
          ? "bg-accent-soft font-semibold text-accent-ink"
          : "font-medium text-ink hover:bg-page"
      }`}
    >
      <Icon size={18} strokeWidth={2} aria-hidden />
      {label}
    </button>
  );
}
