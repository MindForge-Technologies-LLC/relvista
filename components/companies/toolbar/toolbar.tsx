"use client";

import { useMemo, useState } from "react";
import Button from "@/components/_ui/button";
import FilterMenu from "@/components/_common/filter-menu";
import ImportDialog from "@/components/companies/import/import-dialog";
import MobileFilters from "./mobile-filters";
import {
  ACTIVITY_OPTIONS,
  SORT_MENU_OPTIONS,
  ownerOptions,
  stageOptions,
} from "./filter-options";
import type { Member } from "@/lib/db/org";
import type { SortKey } from "@/data/companies";
import {
  TODAY,
  companiesCsvRows,
  type CompanyFilters,
} from "@/lib/companies";
import { downloadCsv } from "@/lib/csv";
import { useCompaniesStore } from "@/stores/companies-store";
import ShareIcon from "@/public/assets/images/companies/toolbar/share.svg";
import ImportIcon from "@/public/assets/images/companies/toolbar/import.svg";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/**
 * Sort, filter, export, add.
 *
 * The owner and stage menus take their options from the workspace — members
 * and the stage names its pipelines actually have — rather than from the
 * fixture lists that made both menus filter the table to nothing. See
 * `filter-options.ts`.
 *
 * ## The menus write to the URL
 *
 * They used to write to a client store, and a sibling component filtered the
 * rows it already had. Each menu now hands the whole next filter set up to
 * `onApply`, which puts it in the address bar and lets the page re-query.
 * `filters` comes back down from the URL on the next render, so there is one
 * copy of this state and the menus cannot disagree with the table.
 */
export default function CompaniesToolbar({
  filters,
  matched,
  onApply,
  members,
  stageNames,
}: {
  filters: CompanyFilters;
  matched: number;
  onApply: (filters: CompanyFilters) => void;
  members: Member[];
  stageNames: string[];
}) {
  const setNewCompanyOpen = useCompaniesStore(
    (state) => state.setNewCompanyOpen,
  );

  const [importOpen, setImportOpen] = useState(false);

  const owners = useMemo(() => ownerOptions(members), [members]);
  const stages = useMemo(() => stageOptions(stageNames), [stageNames]);

  /*
   * Exports what is on screen, which is now what the server sent rather than
   * a second filtering pass in the browser. Past the page cap that is the
   * first `COMPANIES_PAGE` of the matched set — the footer says as much, and
   * a CSV of the visible rows is still the rows the person is looking at.
   */
  function exportCsv() {
    const { companies } = useCompaniesStore.getState();
    downloadCsv(`companies-${TODAY}.csv`, companiesCsvRows(companies));
  }

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-4">
      <MobileFilters
        className="sm:hidden"
        filters={filters}
        matched={matched}
        onApply={onApply}
        owners={owners}
        stages={stages}
      />

      <div className="hidden min-w-0 flex-wrap gap-2 sm:flex">
        <FilterMenu
          label="Sort by"
          value={filters.sortBy}
          options={SORT_MENU_OPTIONS}
          onChange={(value) =>
            onApply({ ...filters, sortBy: value as SortKey })
          }
        />
        <FilterMenu
          label="Filter"
          value={filters.owner}
          options={owners}
          onChange={(owner) => onApply({ ...filters, owner })}
        />
        <FilterMenu
          label="Stage"
          value={filters.stage}
          options={stages}
          onChange={(stage) => onApply({ ...filters, stage })}
        />
        <FilterMenu
          label="Last Activity"
          value={String(filters.activityWindow)}
          options={ACTIVITY_OPTIONS}
          onChange={(value) =>
            onApply({ ...filters, activityWindow: Number(value) })
          }
        />
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {/*
          Import sits beside Export because they are the same job in two
          directions, and because a toolbar that can only send data out is
          the first thing somebody notices when they arrive holding a
          spreadsheet.
        */}
        <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
          <ImportIcon aria-hidden className="size-3" />
          Import
        </Button>
        <Button variant="secondary" size="sm" onClick={exportCsv}>
          <ShareIcon aria-hidden className="size-3" />
          Export
        </Button>
        <Button
          variant="primary"
          size="sm"
          onClick={() => setNewCompanyOpen(true)}
        >
          <PlusIcon aria-hidden className="size-3" />
          New Company
        </Button>
      </div>

      <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
