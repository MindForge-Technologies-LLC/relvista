"use client";

import { useState, useTransition, type FormEvent } from "react";
import Button from "@/components/_ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import Field from "@/components/_ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import FormSection from "@/components/companies/new-company/form-section";
import DealFields, { EMPTY_DEAL_FORM, type DealFormState } from "./deal-fields";
import { createDealAction } from "@/app/actions/deals";
import type { CompanyOption } from "@/lib/db/companies";
import type { BoardStage } from "@/lib/db/deals";
import type { Member } from "@/lib/db/org";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

/**
 * Add a deal to the board.
 *
 * There was no way to do this. Deals existed only as a side effect of the
 * New Company form — which creates them by splitting one pipeline figure
 * evenly — so a board could be dragged around and never added to, and the
 * second deal with an existing customer had to be written in SQL.
 *
 * The stage defaults to the column the button was pressed in, and the
 * probability follows that stage's default until somebody moves the slider.
 * Those are the two things the board already knows and the form should not
 * ask twice.
 */
export default function NewDealDialog({
  open,
  onOpenChange,
  companies,
  stages,
  members,
  defaultStageId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: CompanyOption[];
  stages: BoardStage[];
  members: Member[];
  defaultStageId: number | null;
}) {
  const [form, setForm] = useState<DealFormState>(EMPTY_DEAL_FORM);
  const [companyId, setCompanyId] = useState("");
  const [stageId, setStageId] = useState(
    defaultStageId === null ? "" : String(defaultStageId),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function update<K extends keyof DealFormState>(
    key: K,
    value: DealFormState[K],
  ) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  /*
   * Choosing a stage adopts its default probability, unless the slider has
   * been moved away from the previous stage's default — the same rule
   * `moveDeal` applies on the board, so a deal created in Negotiation starts
   * at Negotiation's odds without overriding a judgement somebody has
   * already made.
   */
  function chooseStage(value: string) {
    const previous = stages.find((stage) => String(stage.id) === stageId);
    const next = stages.find((stage) => String(stage.id) === value);
    setStageId(value);

    if (next && (!previous || form.probability === previous.probability)) {
      update("probability", next.probability);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!companyId) {
      setError("Choose an account for this deal.");
      return;
    }
    if (!stageId) {
      setError("Choose a stage for this deal.");
      return;
    }

    startTransition(async () => {
      const result = await createDealAction({
        companyId: Number(companyId),
        stageId: Number(stageId),
        name: form.name.trim(),
        value: form.value,
        probability: form.probability,
        expectedClose: form.expectedClose || null,
        ownerId: form.ownerId ? Number(form.ownerId) : null,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setForm(EMPTY_DEAL_FORM);
      setCompanyId("");
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>New deal</DialogTitle>
            <DialogDescription>
              It will appear on the board in the stage you choose.
            </DialogDescription>
          </DialogHeader>

          <FormSection title="Account & stage">
            <Field label="Account" htmlFor="deal-company" required>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger id="deal-company">
                  <SelectValue placeholder="Choose an account" />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((company) => (
                    <SelectItem key={company.id} value={String(company.id)}>
                      {company.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Stage" htmlFor="deal-stage" required>
              <Select value={stageId} onValueChange={chooseStage}>
                <SelectTrigger id="deal-stage">
                  <SelectValue placeholder="Choose a stage" />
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
          </FormSection>

          <FormSection title="Deal">
            <DealFields
              idPrefix="deal"
              form={form}
              members={members}
              disabled={pending}
              onChange={update}
            />
          </FormSection>

          <DialogFooter className="flex-col items-stretch gap-2 sm:flex-row sm:items-center">
            {error && (
              <p role="alert" className="text-danger mr-auto text-[12px]">
                {error}
              </p>
            )}
            <DialogClose asChild>
              <Button variant="subtle" size="sm" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              disabled={pending}
            >
              <PlusIcon aria-hidden className="size-3" />
              {pending ? "Saving…" : "Create deal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
