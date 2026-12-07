"use client";
import { TableCell } from "@/components/_ui/table";

import { Checkbox } from "@/components/_ui/checkbox";
import { ScrollArea } from "@/components/_ui/scroll-area";
import EmptyState from "@/components/_common/empty-state";
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/_ui/table";
import CompanyRow from "./company-row";
import CompanyCards from "./company-cards";
import SelectionBar from "./selection-bar";
import TableFooter from "./table-footer";
import {
  TABLE_CELL_CLASS,
  TABLE_COLUMNS,
  TABLE_GRID_CLASS,
  TABLE_ROW_CLASS,
  type TableColumnKey,
} from "./table-columns";
import type { CompanySummary } from "@/lib/companies";
import type { Member } from "@/lib/db/org";
import { cn } from "@/lib/utils";
import { useCompaniesStore } from "@/stores/companies-store";

/**
 * The table.
 *
 * ## It no longer filters
 *
 * `visible` was `filterCompanies(companies, …)` over the hydrated rows. The
 * rows arriving from the server are already the filtered, sorted answer, so
 * the list is rendered in the order it was given. Filtering a second time
 * here is how the browser came to be narrowing a set that had itself been
 * capped at 500 — see `listCompanies`.
 *
 * The empty row below therefore reports the server's answer rather than a
 * local one, and `matched` tells the footer whether what is on screen is all
 * of it.
 */
export default function CompaniesTable({
  members,
  matched,
  summary,
  pending,
  filtered,
  visible,
}: {
  members: Member[];
  matched: number;
  summary: CompanySummary;
  /** A filter change is in flight; these rows are the previous answer. */
  pending: boolean;
  /** At least one filter is narrowing the list, so empty has a cause. */
  filtered: boolean;
  /** Columns chosen for this list (`cols` in the URL). */
  visible: Set<TableColumnKey>;
}) {
  const columns = TABLE_COLUMNS.filter((column) => visible.has(column.key));
  const companies = useCompaniesStore((state) => state.companies);
  const selectedIds = useCompaniesStore((state) => state.selectedIds);
  const detailId = useCompaniesStore((state) => state.detailId);
  const detailOpen = useCompaniesStore((state) => state.detailOpen);
  const toggleSelected = useCompaniesStore((state) => state.toggleSelected);
  const setSelected = useCompaniesStore((state) => state.setSelected);
  const openDetail = useCompaniesStore((state) => state.openDetail);
  const openProfile = useCompaniesStore((state) => state.openProfile);
  const setNewCompanyOpen = useCompaniesStore(
    (state) => state.setNewCompanyOpen,
  );

  const selectedVisible = companies.filter((company) =>
    selectedIds.includes(company.id),
  );
  const allSelected =
    companies.length > 0 && selectedVisible.length === companies.length;
  const someSelected = selectedVisible.length > 0 && !allSelected;

  function toggleAll() {
    setSelected(allSelected ? [] : companies.map((company) => company.id));
  }

  /*
   * Two different emptinesses. This said "No companies match the current
   * filters" either way, which told a workspace on its first day that its
   * filters were hiding something. The unfiltered one carries the action:
   * a first day that reads "No companies yet." and stops is a dead end with
   * good manners. Shared by the table and the phone list.
   */
  const empty = filtered ? (
    "No companies match the current filters."
  ) : (
    <EmptyState
      title="No companies yet"
      actions={[
        {
          label: "Add a company",
          onClick: () => setNewCompanyOpen(true),
        },
      ]}
    >
      Every deal, contact and task hangs off an account, so this is where a
      workspace starts. Add one by hand, or use Import in the toolbar to bring a
      CSV — every row is previewed before anything is saved.
    </EmptyState>
  );

  return (
    <div
      className={cn(
        "border-border ease-power3-out flex min-h-0 flex-1 flex-col border-t transition-opacity duration-150",
        /*
         * Dimmed, not replaced. These rows are the previous answer and still
         * worth reading while the new one is fetched; swapping them for a
         * spinner would throw away what the reader was looking at for the
         * sake of saying "loading". The footer dims with them, because its
         * totals describe the same stale set.
         */
        pending && "opacity-60",
      )}
      aria-busy={pending || undefined}
    >
      <SelectionBar selected={selectedVisible} members={members} />
      {/*
        Below md the nine-column grid needs ~1,100px and became a sideways
        scroll on every phone, the one place reps check their pipeline from.
        A phone gets a card per account with the figures that matter on the
        move; the grid stays for screens wide enough to read it.
      */}
      <CompanyCards
        companies={companies}
        selectedIds={selectedIds}
        activeId={detailOpen ? detailId : null}
        onToggle={toggleSelected}
        onOpen={openDetail}
        empty={empty}
      />
      <ScrollArea orientation="both" className="min-h-0 flex-1 max-md:hidden">
        <Table
          role="table"
          className={cn(TABLE_GRID_CLASS, "w-full")}
          // The column count follows the chosen columns.
          style={{
            gridTemplateColumns: `repeat(${columns.length}, max-content)`,
          }}
        >
          <TableHeader role="rowgroup" className="contents">
            <TableRow role="row" className={TABLE_ROW_CLASS}>
              {columns.map((column) => (
                <TableHead
                  key={column.key}
                  role="columnheader"
                  className={cn(TABLE_CELL_CLASS, column.className)}
                >
                  {column.key === "name" ? (
                    <span className="flex items-center gap-5">
                      <Checkbox
                        checked={
                          allSelected
                            ? true
                            : someSelected
                              ? "indeterminate"
                              : false
                        }
                        onCheckedChange={toggleAll}
                        aria-label="Select all companies"
                      />
                      {column.label}
                    </span>
                  ) : (
                    column.label
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup" className="contents">
            {companies.map((company) => (
              <CompanyRow
                key={company.id}
                company={company}
                columns={visible}
                selected={selectedIds.includes(company.id)}
                active={detailOpen && detailId === company.id}
                onToggle={() => toggleSelected(company.id)}
                onOpen={() => openDetail(company.id)}
                /*
                 * The owner's id, not their name — and absent when the
                 * account has no owner, which is what stops "Unassigned"
                 * being a clickable person.
                 */
                onOpenOwner={
                  company.ownerId
                    ? () => openProfile(company.ownerId!)
                    : undefined
                }
              />
            ))}
            {companies.length === 0 && (
              <TableRow role="row" className={TABLE_ROW_CLASS}>
                <TableCell
                  role="cell"
                  className="caption-style text-muted-foreground col-span-full flex min-h-[120px] items-center justify-center"
                >
                  {/*
                    Two different emptinesses. This said "No companies match
                    the current filters" either way, which told a workspace
                    on its first day that its filters were hiding something.

                    And the unfiltered one now carries the action: a first
                    day that reads "No companies yet." and stops is a dead
                    end with good manners.
                  */}
                  {empty}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </ScrollArea>
      <TableFooter
        shown={companies.length}
        matched={matched}
        summary={summary}
      />
    </div>
  );
}
