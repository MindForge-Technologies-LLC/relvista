"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/_ui/sheet";
import SidebarContent from "./sidebar-content";
import type { NavCounts } from "@/lib/db/counts";
import type { PipelineSummary } from "@/lib/db/pipelines";
import type { TeamSummary } from "@/lib/db/teams";
import type { Billing } from "@/lib/db/billing";
import type { Favorite } from "@/lib/db/saved-views";
import SidebarResizer from "./sidebar-resizer";
import { useCompaniesStore } from "@/stores/companies-store";

export default function Sidebar({
  counts,
  pipelines,
  teams,
  billing,
  favorites,
  canManage,
}: {
  counts: NavCounts;
  pipelines: PipelineSummary[];
  teams: TeamSummary[];
  billing: Billing | null;
  favorites: Favorite[];
  /** Owners and admins may add a pipeline or a team. */
  canManage: boolean;
}) {
  const sidebarOpen = useCompaniesStore((state) => state.sidebarOpen);
  const setSidebarOpen = useCompaniesStore((state) => state.setSidebarOpen);

  return (
    <>
      <aside className="relative hidden w-(--sidebar-width) shrink-0 border-r border-sidebar-border bg-sidebar lg:flex lg:flex-col">
        <SidebarContent
            counts={counts}
            pipelines={pipelines}
            teams={teams}
            billing={billing}
            favorites={favorites}
            canManage={canManage}
          />
        <SidebarResizer />
      </aside>

      <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <SheetContent
          side="left"
          className="w-[254px] max-w-[85vw] border-sidebar-border bg-sidebar"
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">
            Relvista sections and pipelines
          </SheetDescription>
          <SidebarContent
            counts={counts}
            pipelines={pipelines}
            teams={teams}
            billing={billing}
            favorites={favorites}
            canManage={canManage}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}
