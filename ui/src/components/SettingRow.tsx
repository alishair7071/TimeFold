import type { ReactNode } from "react";

/** One line of a settings card: what it is on the left, the control on the right. */
export function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-t border-border py-5 first:border-t-0">
      <div>
        <p className="text-[15px] font-semibold">{label}</p>
        {hint !== undefined && <p className="mt-0.5 text-body text-ink-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
