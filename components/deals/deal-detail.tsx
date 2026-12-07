"use client";

import { useEffect, useState, useTransition } from "react";
import { moneyInput } from "@/lib/money";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { ScrollArea } from "@/components/_ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/_ui/sheet";
import DetailSection from "@/components/companies/detail/detail-section";
import DealFields, { EMPTY_DEAL_FORM, type DealFormState } from "./deal-fields";
import { loadDealAction, updateDealAction } from "@/app/actions/deals";
import type { BoardStage, DealDetail as DealDetailData } from "@/lib/db/deals";
import type { Member } from "@/lib/db/org";
import { ago } from "@/lib/time";
import ClipboardIcon from "@/public/assets/images/companies/sidebar/clipboard.svg";
import XIcon from "@/public/assets/images/companies/detail/x.svg";

/**
 * One deal, open for editing.
 *
 * A card on the board could be dragged to another column and that was the
 * whole of it: clicking one did nothing, so a value typed wrong at creation
 * stayed wrong, a close date could never be set after the fact, and handing
 * a deal to a colleague meant an UPDATE by hand.
 *
 * ## The stage select is not part of the form
 *
 * It saves on change, through the same `moveDealAction` the board's drag
 * uses. Stage carries three rules — inherit the stage's probability only
 * when the deal has not overridden it, stamp `closed_at` on the first close
 * and not the second, log the move — and routing it through the Save button
 * instead would be a second implementation of all three.
 *
 * ## The history is the activity log
 *
 * Every move and every edit writes an `activities` row, and that table is
 * append-only by withheld privilege. So this is a record of what happened to
 * the deal rather than a summary somebody can tidy up.
 */

function formToPatch(form: DealFormState) {
  return {
    name: form.name.trim(),
    value: form.value,
    probability: form.probability,
    expectedClose: form.expectedClose || null,
    ownerId: form.ownerId ? Number(form.ownerId) : null,
  };
}

function formFor(deal: DealDetailData): DealFormState {
  return {
    name: deal.name,
    value: moneyInput(deal.valueMinor),
    probability: deal.probability,
    expectedClose: deal.expectedClose ?? "",
    ownerId: deal.ownerId === null ? "" : String(deal.ownerId),
  };
}

export default function DealDetail({
  dealId,
  stages,
  members,
  canEdit,
  onClose,
  onMoveStage,
}: {
  dealId: number | null;
  stages: BoardStage[];
  members: Member[];
  canEdit: boolean;
  onClose: () => void;
  onMoveStage: (dealId: number, stageId: number) => void;
}) {
  /*
   * The deal carries the id it answers, so "still loading" is derived
   * rather than a second piece of state — the pattern the other panels use,
   * and the one that keeps `react-hooks/set-state-in-effect` satisfied.
   */
  const [loaded, setLoaded] = useState<{
    dealId: number;
    deal: DealDetailData | null;
    error: string | null;
  } | null>(null);

  /** Null until the form has been opened for this deal; then the edits. */
  const [edits, setEdits] = useState<{
    dealId: number;
    form: DealFormState;
  } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    if (dealId === null) return;

    let active = true;
    const requested = dealId;

    loadDealAction(requested).then((result) => {
      if (!active) return;
      setLoaded({
        dealId: requested,
        deal: result.ok ? result.deal : null,
        error: result.ok ? null : result.error,
      });
    });

    return () => {
      active = false;
    };
  }, [dealId]);

  const current = loaded?.dealId === dealId ? loaded : null;
  const deal = current?.deal ?? null;
  const loadError = current?.error ?? null;
  const loading = dealId !== null && current === null;

  // The saved values unless this deal has been edited in this session of the
  // panel, which is what makes reopening it show the row rather than a stale
  // draft from the last deal that was open.
  const form =
    edits?.dealId === dealId && edits
      ? edits.form
      : deal
        ? formFor(deal)
        : EMPTY_DEAL_FORM;

  function update<K extends keyof DealFormState>(
    key: K,
    value: DealFormState[K],
  ) {
    if (dealId === null) return;
    setEdits((previous) => {
      const base = previous?.dealId === dealId ? previous.form : form;
      return { dealId, form: { ...base, [key]: value } };
    });
  }

  function save() {
    if (dealId === null) return;
    const patch = formToPatch(form);

    if (patch.name.length === 0) {
      setSaveError("A deal needs a name.");
      return;
    }

    startSaving(async () => {
      const result = await updateDealAction(dealId, {
        ...patch,
        revision: deal!.revision,
      });
      if (!result.ok) {
        setSaveError(result.error);
        return;
      }
      setSaveError(null);
      setEdits(null);
      onClose();
    });
  }

  return (
    <Sheet
      open={dealId !== null}
      onOpenChange={(next) => {
        if (!next) {
          setEdits(null);
          setSaveError(null);
          onClose();
        }
      }}
    >
      <SheetContent side="right" className="sm:w-[520px] sm:max-w-[520px]">
        <SheetHeader>
          <div className="flex items-center gap-2">
            <ClipboardIcon aria-hidden className="text-icon size-3.5" />
            <SheetTitle>Deal</SheetTitle>
            <Button size="sm" variant="subtle" href={`/deals/${dealId}`}>
              Details and next actions
            </Button>
            <Button
              size="sm"
              variant="secondary"
              href={`/tasks/new?deal=${dealId}`}
            >
              Next action
            </Button>
            <Button
              size="sm"
              variant="subtle"
              href={`/activities/new?deal=${dealId}`}
            >
              Log activity
            </Button>
          </div>
          <SheetDescription className="sr-only">
            Value, probability, close date, owner and history
          </SheetDescription>
          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1"
              aria-label="Close deal"
            >
              <XIcon aria-hidden className="text-foreground size-4" />
            </Button>
          </SheetClose>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          {loading && <p className="caption-style text-subtle p-5">Loading…</p>}
          {loadError && (
            <p className="caption-style text-subtle p-5">{loadError}</p>
          )}

          {deal && (
            <>
              <DetailSection title={deal.companyName}>
                <Field label="Stage" htmlFor="deal-detail-stage">
                  <Select
                    value={String(deal.stageId)}
                    disabled={!canEdit || saving}
                    onValueChange={(value) =>
                      onMoveStage(deal.id, Number(value))
                    }
                  >
                    <SelectTrigger id="deal-detail-stage">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {stages.map((stage) => (
                        <SelectItem key={stage.id} value={String(stage.id)}>
                          {stage.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {deal.closedAt && (
                  <p className="caption-style text-soft">
                    Closed {ago(deal.closedAt)}.
                  </p>
                )}
              </DetailSection>

              <DetailSection title="Details">
                <DealFields
                  idPrefix="deal-detail"
                  form={form}
                  members={members}
                  disabled={!canEdit || saving}
                  onChange={update}
                />
              </DetailSection>

              <DetailSection title="Stage and close-date history">
                <p className="caption-style text-subtle">
                  Latest 50 changes since tracking began.
                </p>
                {deal.changes.length === 0 ? (
                  <p className="caption-style text-subtle">
                    No stage or close-date changes recorded yet.
                  </p>
                ) : (
                  <ol className="flex flex-col gap-3">
                    {deal.changes.map((change) => (
                      <li key={change.id} className="caption-style">
                        {change.oldStageId !== change.newStageId && (
                          <p>
                            Stage: {change.oldStageName} → {change.newStageName}
                          </p>
                        )}
                        {change.oldExpectedClose !==
                          change.newExpectedClose && (
                          <p>
                            Expected close:{" "}
                            {change.oldExpectedClose ?? "Not set"} →{" "}
                            {change.newExpectedClose ?? "Not set"}
                          </p>
                        )}
                        <p className="text-subtle">
                          {change.actorName ?? "System or former member"} ·{" "}
                          {ago(change.changedAt)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </DetailSection>

              <DetailSection title="Activity" className="shadow-none">
                {deal.history.length === 0 ? (
                  <p className="caption-style text-subtle">
                    Nothing has happened to this deal yet.
                  </p>
                ) : (
                  <ol className="flex flex-col gap-3">
                    {deal.history.map((entry) => (
                      <li key={entry.id} className="flex items-start gap-2">
                        <Avatar
                          src={entry.userAvatar}
                          alt=""
                          name={entry.userName}
                          className="mt-px size-4 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="caption-style text-foreground">
                            {entry.subject}
                          </p>
                          <p className="caption-style text-subtle">
                            {entry.userName ?? "Someone who has left"} ·{" "}
                            {ago(entry.occurredAt)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </DetailSection>
            </>
          )}
        </ScrollArea>

        <SheetFooter>
          {saveError ? (
            <span role="alert" className="caption-style text-danger">
              {saveError}
            </span>
          ) : (
            <span className="caption-style text-subtle">
              {deal && !canEdit ? "You have view-only access." : ""}
            </span>
          )}
          <div className="flex items-center gap-2">
            <SheetClose asChild>
              <Button variant="subtle" size="sm" disabled={saving}>
                Cancel
              </Button>
            </SheetClose>
            <Button
              variant="primary"
              size="sm"
              onClick={save}
              disabled={!deal || !canEdit || saving}
            >
              {saving ? "Saving…" : "Save deal"}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
