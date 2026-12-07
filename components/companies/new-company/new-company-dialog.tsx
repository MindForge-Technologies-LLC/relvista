"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import Avatar from "@/components/_ui/avatar";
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
import { Input } from "@/components/_ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import { Slider } from "@/components/_ui/slider";
import SegmentBar from "@/components/_common/segment-bar";
import FormSection from "./form-section";
import LogoUpload from "./logo-upload";
import {
  INTERACTION_TYPES,
  SEGMENTS,
  STAGES,
  type Segment,
  type Stage,
} from "@/data/companies";
import { TODAY } from "@/lib/companies";
import { useCompaniesStore } from "@/stores/companies-store";
import { createCompanyAction } from "@/app/actions/companies";
import type { Member } from "@/lib/db/org";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

type FormState = {
  logo: string | null;
  name: string;
  segment: Segment;
  stage: Stage;
  /** A user id as a string, because Select works in strings. */
  ownerId: string;
  pipelineValue: string;
  openDeals: string;
  winProbability: number;
  interactionDate: string;
  interactionType: string;
};

export type NewCompanyStage = { id: number; name: string; probability: number };

const EMPTY_FORM: FormState = {
  logo: null,
  name: "",
  segment: SEGMENTS[0],
  stage: STAGES[0],
  ownerId: "",
  pipelineValue: "",
  openDeals: "1",
  winProbability: 50,
  interactionDate: TODAY,
  interactionType: INTERACTION_TYPES[0],
};

/**
 * Add a company — and the deals its numbers describe.
 *
 * This used to call `addCompany`, which pushed an object into a client store
 * and nothing else. The company appeared in the table, the toast of success
 * was honest about nothing, and it was gone on reload. It writes to Postgres
 * now, through a Server Action that re-validates every field.
 *
 * The owners are this organisation's members rather than a fixture list of
 * nineteen invented names, and the deals land in the first open stage of the
 * default pipeline.
 */
export default function NewCompanyDialog({
  members,
  stages,
}: {
  members: Member[];
  stages: NewCompanyStage[];
}) {
  const open = useCompaniesStore((state) => state.newCompanyOpen);
  const setOpen = useCompaniesStore((state) => state.setNewCompanyOpen);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const nameRef = useRef<HTMLInputElement>(null);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);

    const name = form.name.trim();
    if (!name) {
      setNameError("Enter a company name.");
      nameRef.current?.focus();
      return;
    }

    startTransition(async () => {
      const result = await createCompanyAction({
        name,
        segment: form.segment,
        ownerId: form.ownerId ? Number(form.ownerId) : null,
        logo: form.logo,
        pipelineValue: Math.max(0, Math.round(Number(form.pipelineValue) || 0)),
        openDeals: Math.max(0, Math.round(Number(form.openDeals) || 0)),
        winProbability: form.winProbability,
        // The first open stage of the default pipeline. The "Stage" field
        // above is the kind of deal (New Logo, Upsell), not where it sits.
        stageId: stages[0]?.id ?? null,
        dealLabel: form.stage,
        interactionDate: form.interactionDate || null,
        interactionLabel: form.interactionType,
      });

      if (!result.ok) {
        setSaveError(result.error);
        return;
      }

      /*
       * Closing is what resets the form, via onCloseAutoFocus. The action
       * already called refresh(), so the table behind this dialog has the new
       * row by the time it closes — no optimistic insert to reconcile.
       */
      setOpen(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-w-[560px]"
        onCloseAutoFocus={() => {
          setForm(EMPTY_FORM);
          setNameError(null);
          setSaveError(null);
        }}
      >
        <form onSubmit={handleSubmit} noValidate className="flex flex-col">
          <DialogHeader>
            <DialogTitle>New Company</DialogTitle>
            <DialogDescription>
              Add a company to the pipeline. Its pipeline value is split across
              the open deals you give it.
            </DialogDescription>
          </DialogHeader>

          <FormSection title="Company">
            <LogoUpload
              value={form.logo}
              companyName={form.name}
              onChange={(logo) => update("logo", logo)}
            />

            <Field
              label="Company name"
              htmlFor="company-name"
              required
              error={nameError ?? undefined}
            >
              <Input
                ref={nameRef}
                id="company-name"
                value={form.name}
                onChange={(event) => {
                  update("name", event.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder="Acme Inc."
                autoComplete="off"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? "company-name-error" : undefined}
                className="aria-invalid:border-danger"
                autoFocus
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Segment" htmlFor="company-segment">
                <Select
                  value={form.segment}
                  onValueChange={(value) => update("segment", value as Segment)}
                >
                  <SelectTrigger id="company-segment">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SEGMENTS.map((segment) => (
                      <SelectItem key={segment} value={segment}>
                        {segment}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Stage" htmlFor="company-stage">
                <Select
                  value={form.stage}
                  onValueChange={(value) => update("stage", value as Stage)}
                >
                  <SelectTrigger id="company-stage">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STAGES.map((stage) => (
                      <SelectItem key={stage} value={stage}>
                        {stage}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FormSection>

          <FormSection title="Ownership & deal">
            <Field label="Account owner" htmlFor="company-owner">
              <Select
                value={form.ownerId}
                onValueChange={(value) => update("ownerId", value)}
              >
                <SelectTrigger id="company-owner">
                  <SelectValue placeholder="Unassigned" />
                </SelectTrigger>
                <SelectContent>
                  {members.map((member) => (
                    <SelectItem key={member.id} value={String(member.id)}>
                      <span className="flex items-center gap-2">
                        {member.avatarUrl && <Avatar src={member.avatarUrl} alt="" />}
                        {member.name}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Pipeline value" htmlFor="company-pipeline">
                <div className="relative">
                  <span
                    aria-hidden
                    className="text-subtle pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[14px] leading-none"
                  >
                    $
                  </span>
                  <Input
                    id="company-pipeline"
                    type="number"
                    min={0}
                    step={1000}
                    inputMode="numeric"
                    value={form.pipelineValue}
                    onChange={(event) =>
                      update("pipelineValue", event.target.value)
                    }
                    placeholder="250000"
                    className="pl-6 tabular-nums"
                  />
                </div>
              </Field>
              <Field label="Open deals" htmlFor="company-deals">
                <Input
                  id="company-deals"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={form.openDeals}
                  onChange={(event) => update("openDeals", event.target.value)}
                  className="tabular-nums"
                />
              </Field>
            </div>

            <Field
              label="Win probability"
              htmlFor="company-win"
              trailing={
                <span className="caption-style text-foreground tabular-nums">
                  {form.winProbability}%
                </span>
              }
            >
              <div className="flex flex-col gap-3">
                <Slider
                  id="company-win"
                  aria-label="Win probability"
                  min={0}
                  max={100}
                  step={1}
                  value={[form.winProbability]}
                  onValueChange={([value]) => update("winProbability", value)}
                />
                <SegmentBar
                  percent={form.winProbability}
                  segments={40}
                  size="compact"
                  className="w-full"
                />
              </div>
            </Field>
          </FormSection>

          <FormSection title="Last interaction">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date" htmlFor="company-interaction-date">
                <Input
                  id="company-interaction-date"
                  type="date"
                  max={TODAY}
                  value={form.interactionDate}
                  onChange={(event) =>
                    update("interactionDate", event.target.value)
                  }
                  className="tabular-nums"
                />
              </Field>
              <Field label="Type" htmlFor="company-interaction-type">
                <Select
                  value={form.interactionType}
                  onValueChange={(value) => update("interactionType", value)}
                >
                  <SelectTrigger id="company-interaction-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INTERACTION_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FormSection>

          <DialogFooter className="flex-col items-stretch gap-2 sm:flex-row sm:items-center">
            {saveError && (
              <p role="alert" className="text-danger mr-auto text-[12px]">
                {saveError}
              </p>
            )}
            <DialogClose asChild>
              <Button variant="subtle" size="sm" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="primary" size="sm" type="submit" disabled={pending}>
              <PlusIcon aria-hidden className="size-3" />
              {pending ? "Saving…" : "Create Company"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
