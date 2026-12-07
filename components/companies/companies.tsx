"use client";

import { useCallback, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ColumnsMenu from "./table/columns-menu";
import { visibleColumns } from "./table/table-columns";

import CompaniesToolbar from "./toolbar/toolbar";
import CompaniesTable from "./table/companies-table";
import CompanyDetail from "./detail/company-detail";
import NewCompanyDialog, {
  type NewCompanyStage,
} from "./new-company/new-company-dialog";
import {
  activeFilterCount,
  companiesHref,
  type CompanyFilters,
  type CompanySummary,
} from "@/lib/companies";
import type { Member } from "@/lib/db/org";

/**
 * The companies screen.
 *
 * The header moved to the layout, because it belongs to every screen rather
 * than this one, and the tab panels went with routing — each tab is a route
 * now. The command menu and the profile panel moved there too: both open from
 * the header, which is on every route, so leaving them here meant ⌘K and the
 * avatar did nothing on ten of the twelve screens.
 *
 * What is left is the screen itself plus the overlays that belong to it.
 *
 * Members and stages are loaded on the server and passed through, so the
 * filters offer real colleagues and the stage names this workspace's
 * pipelines actually use, and "New Company" files against a real stage.
 *
 * ## Why this component is now a client component
 *
 * Because it is where the filter menus and the table meet. Changing a filter
 * is a navigation — the page re-reads from Postgres with the new query
 * string — and Next keeps the current rows on screen until the answer
 * arrives. Something has to hold "a change is in flight" so the table can
 * say so, and that something belongs to whichever component owns both of
 * them rather than to a store both of them reach into.
 */
export default function Companies({
  filters,
  matched,
  summary,
  members,
  stages,
  canEdit,
}: {
  /** Parsed from the URL by the page above. The only copy. */
  filters: CompanyFilters;
  /** Everything the filters match, which is more than the rows past the cap. */
  matched: number;
  summary: CompanySummary;
  members: Member[];
  stages: NewCompanyStage[];
  /** False for a viewer: they read the screen and change nothing on it. */
  canEdit: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const visible = visibleColumns(params.get("cols"));

  /**
   * Writes the whole filter set to the address bar.
   *
   * `replace`, not `push`. A filter is an adjustment to the view rather than
   * a journey, and pushing would mean four menu changes cost four presses of
   * the back button to leave the page. The URL is still an address somebody
   * can copy, bookmark or send, which is the thing that was missing.
   *
   * `scroll: false` because the rows change underneath a toolbar that has
   * not moved; jumping to the top of a list the reader was already partway
   * down is not what pressing a filter asks for.
   */
  const apply = useCallback(
    (next: CompanyFilters) => {
      startTransition(() => {
        /*
         * The filters are rebuilt from scratch, but the saved view being
         * edited (`view`) and the column choice (`cols`) are not filters and
         * have to survive a filter change — otherwise changing a filter
         * would forget which view it was changing.
         */
        const href = new URL(companiesHref(next), "http://x");
        for (const keep of ["view", "cols"]) {
          const value = params.get(keep);
          if (value) href.searchParams.set(keep, value);
        }
        router.replace(`${href.pathname}${href.search}`, { scroll: false });
      });
    },
    [router, params],
  );

  return (
    <>
      <CompaniesToolbar
        filters={filters}
        matched={matched}
        onApply={apply}
        members={members}
        stageNames={stages.map((stage) => stage.name)}
      />
      <div className="flex shrink-0 justify-end px-4 max-md:hidden">
        <ColumnsMenu visible={visible} />
      </div>
      <CompaniesTable
        visible={visible}
        members={members}
        matched={matched}
        summary={summary}
        pending={pending}
        /*
         * Whether an empty table is a filtered-out result or an empty
         * workspace. The sort order is excluded on purpose: sorting nothing
         * is still nothing, and it does not explain the absence.
         */
        filtered={activeFilterCount(filters) > 0}
      />
      <CompanyDetail members={members} canEdit={canEdit} />
      <NewCompanyDialog members={members} stages={stages} />
    </>
  );
}
