import type { HotkeyStatus, StatusResponse } from "@timefold/contracts";
import { Clock, House, ScrollText, Search, TextAlignStart, TriangleAlert } from "lucide-react";
import { NavItem } from "./components/NavItem";
import { RecordingCard } from "./RecordingCard";
import type { PollState } from "./use-polling";

export type Page = "home" | "timeline" | "search" | "event-log";

interface SidebarProps {
  page: Page;
  onNavigate: (page: Page) => void;
  status: PollState<StatusResponse>;
  /** Absent in a plain browser, where there is no shortcut. */
  hotkey: HotkeyStatus | undefined;
}

/**
 * Brand, navigation and recording status.
 *
 * Main pages at the top; Settings arrives with the phase that needs it. Debug
 * tools sit apart at the bottom, so they never read as part of the product.
 */
export function Sidebar({ page, onNavigate, status, hotkey }: SidebarProps) {
  return (
    <aside className="fixed inset-y-0 left-0 flex w-sidebar flex-col border-r border-border bg-surface px-5 py-7">
      <div className="mb-8 flex items-center gap-3.5 px-2">
        <span className="grid size-10 place-items-center rounded-control bg-accent text-white">
          <Clock size={20} strokeWidth={2.25} aria-hidden />
        </span>
        <span className="text-[21px] font-extrabold tracking-[-0.02em]">TimeFold</span>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-1.5">
        <NavItem
          icon={House}
          label="Home"
          active={page === "home"}
          onSelect={() => {
            onNavigate("home");
          }}
        />
        <NavItem
          icon={TextAlignStart}
          label="Timeline"
          active={page === "timeline"}
          onSelect={() => {
            onNavigate("timeline");
          }}
        />
        <NavItem
          icon={Search}
          label="Search"
          active={page === "search"}
          onSelect={() => {
            onNavigate("search");
          }}
        />
      </nav>

      <div className="mt-auto">
        <nav aria-label="Debug" className="mb-4">
          <p className="mb-1.5 flex items-center gap-3 px-4 text-[11px] font-semibold tracking-[0.08em] text-ink-muted uppercase">
            Debug
            <span className="h-px flex-1 bg-border" aria-hidden />
          </p>
          <NavItem
            icon={ScrollText}
            label="Event log"
            active={page === "event-log"}
            onSelect={() => {
              onNavigate("event-log");
            }}
          />
        </nav>
        {hotkey?.registered === false && (
          <p
            role="status"
            className="mb-3 flex gap-2.5 rounded-control border border-danger-border bg-danger-soft px-3.5 py-2.5 text-meta text-danger-ink"
          >
            <TriangleAlert size={16} strokeWidth={2} aria-hidden className="mt-0.5 shrink-0" />
            <span>Shortcut unavailable — another app is using {hotkey.label}</span>
          </p>
        )}
        <RecordingCard state={status} />
      </div>
    </aside>
  );
}
