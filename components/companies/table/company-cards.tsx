"use client";

import type { ReactNode } from "react";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import SegmentBar from "@/components/_common/segment-bar";
import type { Company } from "@/data/companies";
import { formatDate, formatMoney } from "@/lib/companies";

/**
 * The companies list on a phone.
 *
 * The same rows, store and selection as the table — only the layout
 * differs. Each card carries what a rep checks between meetings: the
 * account, its owner, the open pipeline, how likely it is to land and when
 * anyone last touched it. Segment chips and the activity sparkline stay on
 * the wide layout; at this size they were noise around the numbers.
 *
 * Tapping a card opens the same detail panel the table row opens, so editing
 * on a phone is the same flow rather than a second one to keep in step.
 */
export default function CompanyCards({
  companies,
  selectedIds,
  activeId,
  onToggle,
  onOpen,
  empty,
}: {
  companies: Company[];
  selectedIds: string[];
  activeId: string | null;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  empty: ReactNode;
}) {
  return (
    <ul
      aria-label="Companies"
      className="min-h-0 flex-1 overflow-auto md:hidden"
    >
      {companies.length === 0 && (
        <li className="caption-style text-muted-foreground flex min-h-[160px] items-center justify-center px-4 text-center">
          {empty}
        </li>
      )}
      {companies.map((company) => {
        const selected = selectedIds.includes(company.id);
        return (
          <li
            key={company.id}
            data-active={activeId === company.id || selected}
            className="border-border data-[active=true]:bg-card flex items-start gap-3 border-b px-4 py-3"
          >
            <span className="pt-0.5">
              <Checkbox
                checked={selected}
                onCheckedChange={() => onToggle(company.id)}
                aria-label={`Select ${company.name}`}
              />
            </span>
            {/*
              A Button, so the card is reachable and operable by keyboard and
              screen reader, not only by a tap on a div. Its pill shape and
              centring are undone here: this one is a whole card.
            */}
            <Button
              variant="ghost"
              size="none"
              onClick={() => onOpen(company.id)}
              className="text-foreground flex min-w-0 flex-1 flex-col items-stretch gap-1.5 rounded-md text-left leading-normal font-normal whitespace-normal hover:bg-transparent"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[14px] font-medium">
                  {company.name}
                </span>
                <span className="shrink-0 text-[13px] tabular-nums">
                  <span className="text-muted-foreground">$</span>
                  {formatMoney(company.pipelineValue)}
                </span>
              </span>
              <span className="text-subtle flex items-center justify-between gap-3 text-[12px]">
                <span className="truncate">{company.owner}</span>
                <span className="shrink-0 tabular-nums">
                  {company.openDeals} open
                </span>
              </span>
              <span className="text-subtle flex items-center justify-between gap-3 text-[12px]">
                <span className="flex items-center gap-2">
                  <SegmentBar
                    percent={company.winProbability}
                    className="w-[56px]"
                  />
                  <span className="tabular-nums">
                    {company.winProbability}%
                  </span>
                </span>
                <span className="truncate tabular-nums">
                  {formatDate(company.lastInteraction.date)}
                </span>
              </span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
