"use client";

import Asset from "@/components/_ui/asset";
import Avatar from "@/components/_ui/avatar";
import { CommandItem } from "@/components/_ui/command";
import Tag from "@/components/_ui/tag";
import SegmentBar from "@/components/_common/segment-bar";
import { tagTone } from "@/data/companies";
import { formatMoney } from "@/lib/companies";
import type {
  SearchCompany,
  SearchContact,
  SearchDeal,
} from "@/lib/db/search";
import { cn } from "@/lib/utils";
import BookClosedIcon from "@/public/assets/images/companies/sidebar/book-closed.svg";
import ClipboardIcon from "@/public/assets/images/companies/sidebar/clipboard.svg";

/**
 * Rows for the command menu.
 *
 * Five columns rather than six: the old table had a "Last interaction" column
 * fed by `company.lastInteraction`, which the search query does not carry and
 * which nobody scans a shortcut for. The remaining ones all come from rows.
 */
export const COMMAND_TABLE_GRID =
  "grid grid-cols-[minmax(0,1fr)_96px] gap-x-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1fr)_96px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_96px_120px]";

const HEADERS = [
  { label: "Company", className: "" },
  { label: "Segment", className: "hidden md:block" },
  { label: "Account owner", className: "hidden md:block" },
  { label: "Pipeline", className: "text-right" },
  { label: "Win probability", className: "hidden text-right lg:block" },
];

export function CommandTableHeader() {
  return (
    <div
      aria-hidden
      className={cn(
        COMMAND_TABLE_GRID,
        "caption-style border-line-strong text-subtle h-9 items-center border-b px-4",
      )}
    >
      {HEADERS.map((header) => (
        <span key={header.label} className={cn("truncate", header.className)}>
          {header.label}
        </span>
      ))}
    </div>
  );
}

/** The square badge every row leads with: a logo, or the initial. */
function Badge({ logoUrl, name }: { logoUrl?: string | null; name: string }) {
  return (
    <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-md shadow-[0px_0px_0px_1px_var(--border)]">
      {logoUrl ? (
        <Asset
          type="image"
          src={logoUrl}
          alt=""
          width={1}
          height={1}
          fit="contain"
          className="size-3.5"
        />
      ) : (
        <span className="caption-style text-soft">{name.slice(0, 1)}</span>
      )}
    </span>
  );
}

export function CommandCompanyRow({
  company,
  onSelect,
}: {
  company: SearchCompany;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={`company-${company.id}`}
      onSelect={onSelect}
      className={cn(COMMAND_TABLE_GRID, "text-foreground h-11 gap-x-4")}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Badge logoUrl={company.logoUrl} name={company.name} />
        <span className="truncate">{company.name}</span>
      </span>

      <span className="hidden min-w-0 items-center gap-[3px] overflow-hidden md:flex">
        {company.segment && (
          <Tag tone={tagTone(company.segment)} size="sm">
            {company.segment}
          </Tag>
        )}
      </span>

      <span className="text-soft hidden min-w-0 items-center gap-1.5 md:flex">
        {company.ownerName ? (
          <>
            <Avatar
              src={company.ownerAvatar}
              alt=""
              name={company.ownerName}
            />
            <span className="truncate">{company.ownerName}</span>
          </>
        ) : (
          <span className="text-subtle truncate">Unassigned</span>
        )}
      </span>

      <span className="flex items-center justify-end gap-1 tabular-nums">
        <span className="text-muted-foreground">$</span>
        {formatMoney(Math.round(company.pipelineValueMinor / 100))}
      </span>

      <span className="hidden items-center justify-end gap-2 tabular-nums lg:flex">
        <SegmentBar percent={company.winProbability} className="w-[60px]" />
        <span className="w-[4ch] text-right">{company.winProbability}%</span>
      </span>
    </CommandItem>
  );
}

/*
 * Contacts and deals are single lines rather than table rows.
 *
 * They have nothing to put in the company columns, and borrowing that grid
 * would line up an email under "Segment". The row says where selecting it
 * lands, because this application has no contact or deal screen to open —
 * both go to the account they belong to.
 */
export function CommandContactRow({
  contact,
  onSelect,
}: {
  contact: SearchContact;
  onSelect: () => void;
}) {
  const detail = [contact.title, contact.email].filter(Boolean).join(" · ");

  return (
    <CommandItem
      value={`contact-${contact.id}`}
      onSelect={onSelect}
      className="text-foreground h-11 gap-2.5"
    >
      <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-md shadow-[0px_0px_0px_1px_var(--border)]">
        <BookClosedIcon aria-hidden className="text-soft size-3" />
      </span>
      <span className="min-w-0 flex-1 truncate">{contact.name}</span>
      {detail && (
        <span className="caption-style text-subtle hidden min-w-0 flex-1 truncate md:block">
          {detail}
        </span>
      )}
      <span className="caption-style text-soft shrink-0 truncate">
        {contact.companyName ?? "No account"}
      </span>
    </CommandItem>
  );
}

export function CommandDealRow({
  deal,
  onSelect,
}: {
  deal: SearchDeal;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={`deal-${deal.id}`}
      onSelect={onSelect}
      className="text-foreground h-11 gap-2.5"
    >
      <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-md shadow-[0px_0px_0px_1px_var(--border)]">
        <ClipboardIcon aria-hidden className="text-soft size-3" />
      </span>
      <span className="min-w-0 flex-1 truncate">{deal.name}</span>
      <span className="caption-style text-subtle hidden min-w-0 flex-1 truncate md:block">
        {deal.companyName} · {deal.stageName}
      </span>
      <span className="shrink-0 tabular-nums">
        <span className="text-muted-foreground">$</span>
        {formatMoney(Math.round(deal.valueMinor / 100))}
      </span>
    </CommandItem>
  );
}
