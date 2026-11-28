import type { StatusResponse } from "@timefold/contracts";
import { Clock, TextAlignStart } from "lucide-react";
import { NavItem } from "./components/NavItem";
import { RecordingCard } from "./RecordingCard";
import type { PollState } from "./use-polling";

/**
 * Brand, navigation and recording status. Phase 1 has one page, so there is
 * one nav item; Home, Search and Settings arrive with the phases that need them.
 */
export function Sidebar({ status }: { status: PollState<StatusResponse> }) {
  return (
    <aside className="fixed inset-y-0 left-0 flex w-sidebar flex-col border-r border-border bg-surface px-5 py-7">
      <div className="mb-8 flex items-center gap-3.5 px-2">
        <span className="grid size-10 place-items-center rounded-control bg-accent text-white">
          <Clock size={20} strokeWidth={2.25} aria-hidden />
        </span>
        <span className="text-[21px] font-extrabold tracking-[-0.02em]">TimeFold</span>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-1.5">
        <NavItem icon={TextAlignStart} label="Timeline" active onSelect={() => undefined} />
      </nav>

      <div className="mt-auto">
        <RecordingCard state={status} />
      </div>
    </aside>
  );
}
