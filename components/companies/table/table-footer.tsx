"use client";

import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/_ui/dropdown-menu";
import { CALCULATIONS, DEFAULT_CALCULATIONS } from "./table-calculations";
import {
  COMPANIES_PAGE,
  formatMoney,
  type CompanySummary,
} from "@/lib/companies";
import { cn } from "@/lib/utils";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

type TableFooterProps = {
  /** Rows actually on screen — at most `COMPANIES_PAGE` of them. */
  shown: number;
  /** Every company the filters match, counted by the query. */
  matched: number;
  summary: CompanySummary;
};

/**
 * Totals under the table.
 *
 * Three of the four cells were labels with a plus icon on them and nothing
 * else — no number, and no handler, because they were `div`s. "Add
 * Calculation" in particular looked like the control that would have made
 * the other two mean something.
 *
 * Each slot is a menu now, so the plus is doing what it looked like it did:
 * the three on screen are a default, and any of them can be swapped for
 * another figure over the same accounts.
 *
 * ## Why the first cell counts two things
 *
 * Because the page is capped and the totals beside it are not. Every figure
 * here covers all `matched` accounts, while the table above shows the first
 * `shown` of them — so when those differ the cell has to say so, or the
 * reader reasonably assumes the sum describes the rows they can see.
 */
export default function TableFooter({
  shown,
  matched,
  summary,
}: TableFooterProps) {
  const [chosen, setChosen] = useState(DEFAULT_CALCULATIONS);

  const truncated = matched > shown;

  function choose(slot: number, key: string) {
    setChosen((previous) =>
      previous.map((current, index) => (index === slot ? key : current)),
    );
  }

  return (
    <div className="caption-style border-border bg-background grid shrink-0 grid-cols-2 gap-px border-b p-px sm:grid-cols-4">
      <div
        className="outline-border flex min-w-0 items-center gap-2 p-3 outline-1"
        title={
          truncated
            ? `The table shows the first ${formatMoney(COMPANIES_PAGE)} of ${formatMoney(matched)} matching accounts. Every total here covers all ${formatMoney(matched)}. Narrow the filters to see the rest.`
            : undefined
        }
      >
        <span className="text-foreground shrink-0 tabular-nums">
          {formatMoney(shown)}
        </span>
        <span className="text-muted-foreground min-w-0 truncate">
          {truncated
            ? `of ${formatMoney(matched)} matched`
            : shown === 1
              ? "Company in view"
              : "Companies in view"}
        </span>
      </div>

      {chosen.map((key, slot) => {
        const calculation =
          CALCULATIONS.find((candidate) => candidate.key === key) ??
          CALCULATIONS[0]!;

        return (
          <DropdownMenu key={slot}>
            <DropdownMenuTrigger
              className={cn(
                "outline-border ease-power3-out flex cursor-pointer items-center gap-2 p-3 text-left outline-1 transition-colors duration-150",
                "focus-visible:outline-ring outline-none hover:bg-[var(--hover-surface)] focus-visible:bg-[var(--hover-surface)]",
              )}
            >
              <PlusIcon
                aria-hidden
                className="text-muted-foreground size-3 shrink-0"
              />
              <span className="text-foreground shrink-0 tabular-nums">
                {calculation.compute(summary, matched)}
              </span>
              <span className="text-muted-foreground min-w-0 truncate">
                {calculation.label}
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuLabel>Show</DropdownMenuLabel>
              {CALCULATIONS.map((candidate) => (
                <DropdownMenuItem
                  key={candidate.key}
                  onSelect={() => choose(slot, candidate.key)}
                >
                  <span className="flex-1">{candidate.label}</span>
                  <span className="text-subtle tabular-nums">
                    {candidate.compute(summary, matched)}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
    </div>
  );
}
