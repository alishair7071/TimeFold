import type { ReactNode } from "react";

/** The white, bordered surface every section sits on. */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-card border border-border bg-surface shadow-card ${className}`}>
      {children}
    </section>
  );
}
