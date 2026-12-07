"use client";

import type { MouseEvent } from "react";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import Tag from "@/components/_ui/tag";
import { TableCell, TableRow } from "@/components/_ui/table";
import SegmentBar from "@/components/_common/segment-bar";
import Sparkline from "@/components/_common/sparkline";
import { tagTone, type Company } from "@/data/companies";
import { formatDate, formatMoney, splitTags } from "@/lib/companies";
import { cn } from "@/lib/utils";
import {
  TABLE_CELL_CLASS,
  TABLE_ROW_CLASS,
  columnClass,
  type TableColumnKey,
} from "./table-columns";
import CalendarIcon from "@/public/assets/images/_common/calendar.svg";
import DotsIcon from "@/public/assets/images/companies/table/dots-horizontal.svg";

type CompanyRowProps = {
  company: Company;
  /** Columns chosen for this list; see `visibleColumns`. */
  columns: Set<TableColumnKey>;
  selected: boolean;
  active: boolean;
  onToggle: () => void;
  onOpen: () => void;
  /** Absent when the account has no owner to open. */
  onOpenOwner?: () => void;
};

function cellClass(key: TableColumnKey) {
  return cn(TABLE_CELL_CLASS, columnClass(key));
}

function stop(event: MouseEvent) {
  event.stopPropagation();
}

export default function CompanyRow({
  company,
  columns,
  selected,
  active,
  onToggle,
  onOpen,
  onOpenOwner,
}: CompanyRowProps) {
  const { visible, hidden } = splitTags(company.tags);

  return (
    <TableRow
      role="row"
      onClick={onOpen}
      data-active={active || selected}
      className={cn(
        TABLE_ROW_CLASS,
        "hover:bg-card/60 data-[active=true]:border-card data-[active=true]:bg-card cursor-pointer",
      )}
    >
      <TableCell role="cell" className={cellClass("name")}>
        <span className="flex items-center gap-5">
          <Checkbox
            checked={selected}
            onCheckedChange={onToggle}
            onClick={stop}
            aria-label={`Select ${company.name}`}
          />
          {company.name}
        </span>
      </TableCell>
      {columns.has("segment") && (
        <TableCell role="cell" className={cellClass("segment")}>
          <span className="flex items-center gap-[3px]">
            {visible.map((tag) => (
              <Tag key={tag} tone={tagTone(tag)}>
                {tag}
              </Tag>
            ))}
            {hidden > 0 && (
              <Tag tone="neutral" size="sm">
                +{hidden}
              </Tag>
            )}
          </span>
        </TableCell>
      )}
      {columns.has("owner") && (
        <TableCell role="cell" className={cellClass("owner")} onClick={stop}>
          {onOpenOwner ? (
            <Button
              variant="ghost"
              size="none"
              onClick={onOpenOwner}
              aria-label={`Open ${company.owner} profile`}
              className="text-foreground -mx-1.5 gap-1.5 px-1.5 py-1 font-normal"
            >
              <Avatar src={company.ownerAvatar} alt="" name={company.owner} />
              {company.owner}
            </Button>
          ) : (
            <span className="text-subtle flex items-center gap-1.5">
              {company.owner}
            </span>
          )}
        </TableCell>
      )}
      {columns.has("openDeals") && (
        <TableCell role="cell" className={cellClass("openDeals")}>
          {company.openDeals}
        </TableCell>
      )}
      {columns.has("pipelineValue") && (
        <TableCell role="cell" className={cellClass("pipelineValue")}>
          <span className="flex items-center gap-1">
            <span className="text-muted-foreground">$</span>
            {formatMoney(company.pipelineValue)}
          </span>
        </TableCell>
      )}
      {columns.has("winProbability") && (
        <TableCell role="cell" className={cellClass("winProbability")}>
          <span className="flex items-center gap-2">
            <SegmentBar percent={company.winProbability} className="w-[72px]" />
            <span className="w-[4ch] text-right">
              {company.winProbability}%
            </span>
          </span>
        </TableCell>
      )}
      {columns.has("trend") && (
        <TableCell role="cell" className={cellClass("trend")}>
          <Sparkline values={company.trend} />
        </TableCell>
      )}
      {columns.has("lastInteraction") && (
        <TableCell role="cell" className={cellClass("lastInteraction")}>
          <span className="flex items-center gap-1">
            <CalendarIcon
              aria-hidden
              className="text-foreground size-3.5 shrink-0"
            />
            <span className="tabular-nums">
              {formatDate(company.lastInteraction.date)}
            </span>
            <span aria-hidden className="bg-line-strong mx-[3px] h-2 w-px" />
            {company.lastInteraction.label}
          </span>
        </TableCell>
      )}
      <TableCell role="cell" className={cellClass("action")} onClick={stop}>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn(
            "text-foreground",
            active && "bg-[var(--hover-surface)]",
          )}
          aria-label={`Open ${company.name} details`}
          onClick={onOpen}
        >
          <DotsIcon aria-hidden className="size-3" />
        </Button>
      </TableCell>
    </TableRow>
  );
}
