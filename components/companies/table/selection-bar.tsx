"use client";

import { useState, useTransition } from "react";
import { bulkCompanySegmentAction } from "@/app/actions/bulk-companies";
import { Input } from "@/components/_ui/input";
import Field from "@/components/_ui/field";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/_ui/dropdown-menu";
import {
  archiveCompaniesAction,
  assignOwnerAction,
  restoreCompaniesAction,
} from "@/app/actions/companies";
import type { Company } from "@/data/companies";
import type { Member } from "@/lib/db/org";
import { TODAY, companiesCsvRows } from "@/lib/companies";
import { downloadCsv } from "@/lib/csv";
import { useCompaniesStore } from "@/stores/companies-store";
import ShareIcon from "@/public/assets/images/companies/toolbar/share.svg";

type SelectionBarProps = {
  /** The selected rows, in the order the table shows them. */
  selected: Company[];
  members: Member[];
};

/**
 * What a selection is for.
 *
 * Every row in this table has had a checkbox since the prototype, and the
 * header has had a select-all. Ticking them moved `selectedIds` in a client
 * store that nothing read — so on a full screen there were twenty-one
 * controls that changed a highlight and nothing else, and select-all was an
 * invitation to do something the application could not do.
 *
 * Reassigning is the thing a sales manager selects rows in order to do. The
 * export beside it was already possible from the toolbar for the whole
 * filtered table; here it means the rows you picked.
 */
export default function SelectionBar({ selected, members }: SelectionBarProps) {
  const setSelected = useCompaniesStore((state) => state.setSelected);
  const [pending, startTransition] = useTransition();
  const [segment, setSegment] = useState("");
  const [editingSegment, setEditingSegment] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /*
   * What an undo would put back: the ids the server reported archiving, not
   * the ids that were selected. An account already archived before the click
   * is not in the result, so undo cannot resurrect somebody else's work.
   */
  const [undoable, setUndoable] = useState<number[]>([]);

  if (selected.length === 0) return null;

  function assign(ownerId: number | null, label: string) {
    const ids = selected.map((company) => Number(company.id));

    startTransition(async () => {
      const result = await assignOwnerAction(ids, ownerId);

      if (!result.ok) {
        setMessage(result.error);
        return;
      }

      /*
       * The selection is not cleared here. `refresh()` on the server
       * re-renders the page, and `HydrateCompanies` clears it when the new
       * rows arrive — clearing it now as well would empty the bar a beat
       * before the table behind it caught up.
       */
      setMessage(
        result.assigned === 0
          ? `Already ${label}.`
          : `${result.assigned} ${result.assigned === 1 ? "account" : "accounts"} ${label}.`,
      );
    });
  }

  function archive() {
    const ids = selected.map((company) => Number(company.id));

    startTransition(async () => {
      const result = await archiveCompaniesAction(ids);

      if (!result.ok) {
        setMessage(result.error);
        return;
      }

      setUndoable(result.companies.map((company) => company.id));
      setMessage(
        result.companies.length === 1
          ? `Archived ${result.companies[0]!.name}.`
          : `${result.companies.length} accounts archived.`,
      );
    });
  }

  function undo() {
    const ids = undoable;
    setUndoable([]);

    startTransition(async () => {
      const result = await restoreCompaniesAction(ids);
      setMessage(
        result.ok
          ? `${result.companies.length === 1 ? "Account" : `${result.companies.length} accounts`} restored.`
          : result.error,
      );
    });
  }

  return (
    <div className="border-border bg-card flex flex-wrap items-center gap-2 border-b px-4 py-2">
      <span className="caption-style text-foreground">
        {selected.length} selected
      </span>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" disabled={pending}>
            {pending ? "Assigning…" : "Assign owner"}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Assign to</DropdownMenuLabel>
          {members.map((member) => (
            <DropdownMenuItem
              key={member.id}
              onSelect={() => assign(member.id, `assigned to ${member.name}`)}
            >
              <Avatar src={member.avatarUrl} alt="" name={member.name} />
              {member.name}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => assign(null, "left unassigned")}>
            Unassign
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() => setEditingSegment((v) => !v)}
      >
        Set segment
      </Button>
      {editingSegment && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(async () => {
              try {
                const r = await bulkCompanySegmentAction(
                  selected.map((c) => ({
                    id: Number(c.id),
                    revision: c.revision ?? 0,
                  })),
                  segment,
                );
                setMessage(r.ok ? "Segments updated." : r.error);
                if (r.ok) setEditingSegment(false);
              } catch {
                setMessage("Could not update segments.");
              }
            });
          }}
        >
          <Field label="Segment (leave blank to clear)" htmlFor="bulk-segment">
            <Input
              id="bulk-segment"
              value={segment}
              maxLength={100}
              disabled={pending}
              onChange={(e) => setSegment(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            Apply to {selected.length}
          </Button>
        </form>
      )}
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          downloadCsv(
            `companies-selected-${TODAY}.csv`,
            companiesCsvRows(selected),
          )
        }
      >
        <ShareIcon aria-hidden className="size-3" />
        Export
      </Button>

      {/*
        Destructive-looking, and reversible. Nothing is deleted: the row is
        stamped `deleted_at`, its deals and activities stay, and the undo
        beside the message puts it back.
      */}
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={archive}
      >
        Archive
      </Button>

      <Button variant="ghost" size="sm" onClick={() => setSelected([])}>
        Clear
      </Button>

      {/*
        Announced as well as shown: the table behind this re-renders when the
        server responds, and the change to a row's owner cell is easy to miss
        on a long list.
      */}
      <span
        role="status"
        aria-live="polite"
        className="caption-style text-subtle"
      >
        {message}
      </span>

      {undoable.length > 0 && (
        <Button variant="ghost" size="sm" disabled={pending} onClick={undo}>
          Undo
        </Button>
      )}
    </div>
  );
}
