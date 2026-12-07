"use client";

import Avatar from "@/components/_ui/avatar";
import Field from "@/components/_ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import MobileFilterSheet from "@/components/_common/mobile-filter-sheet";
import { ACTIVITY_OPTIONS, SORT_MENU_OPTIONS } from "./filter-options";
import type { OwnerOption } from "./filter-options";
import type { FilterOption } from "@/components/_common/filter-menu";
import { type SortKey } from "@/data/companies";
import {
  DEFAULT_FILTERS,
  activeFilterCount,
  type CompanyFilters,
} from "@/lib/companies";
type MobileFiltersProps = {
  className?: string;
  filters: CompanyFilters;
  /**
   * How many companies the filters currently match, counted by Postgres over
   * the whole book rather than by the browser over the rows it was sent.
   *
   * It therefore describes the filters as they were when the server last
   * answered: pick a new one and this catches up a moment later, with the
   * sheet still open. That is the honest number — the old one was a count of
   * the first 500 rows and agreed with this only in a small workspace.
   */
  matched: number;
  onApply: (filters: CompanyFilters) => void;
  owners: OwnerOption[];
  stages: FilterOption[];
};

export default function MobileFilters({
  className,
  filters,
  matched,
  onApply,
  owners,
  stages,
}: MobileFiltersProps) {
  const { sortBy, owner, stage, activityWindow } = filters;
  const activeCount = activeFilterCount(filters);

  return (
    <MobileFilterSheet
      className={className}
      activeCount={activeCount}
      description="Sort and filter the companies table"
      resultLabel={`Show ${matched} ${matched === 1 ? "company" : "companies"}`}
      onReset={() => onApply(DEFAULT_FILTERS)}
      resetDisabled={activeCount === 0 && sortBy === "pipelineValue"}
    >
      <Field label="Sort by" htmlFor="mobile-sort">
        <Select
          value={sortBy}
          onValueChange={(value) =>
            onApply({ ...filters, sortBy: value as SortKey })
          }
        >
          <SelectTrigger id="mobile-sort">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_MENU_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="Account owner" htmlFor="mobile-owner">
        <Select
          value={owner}
          onValueChange={(next) => onApply({ ...filters, owner: next })}
        >
          <SelectTrigger id="mobile-owner">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {owners.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {/*
                        A face only for the rows that are people. "All Owners"
                        and "Unassigned" are not, and this used to give them
                        one out of a fixture array keyed by name.
                      */}
                {"avatar" in option ? (
                  <span className="flex items-center gap-2">
                    <Avatar src={option.avatar} alt="" name={option.label} />
                    {option.label}
                  </span>
                ) : (
                  option.label
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="Stage" htmlFor="mobile-stage">
        <Select
          value={stage}
          onValueChange={(next) => onApply({ ...filters, stage: next })}
        >
          <SelectTrigger id="mobile-stage">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {stages.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="Last activity" htmlFor="mobile-activity">
        <Select
          value={String(activityWindow)}
          onValueChange={(value) =>
            onApply({ ...filters, activityWindow: Number(value) })
          }
        >
          <SelectTrigger id="mobile-activity">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ACTIVITY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </MobileFilterSheet>
  );
}
