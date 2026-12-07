"use client";

import Avatar from "@/components/_ui/avatar";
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
import type { Member } from "@/lib/db/org";

/**
 * The five fields of a deal that a stage change does not own.
 *
 * Shared by the New Deal dialog and the deal panel, because they ask for the
 * same things and two copies of a form are two sets of validation that
 * eventually disagree about what a value may be.
 *
 * Value is held as the string the input gives, not a number: parsing on
 * every keystroke turns an empty box into 0 and makes a leading minus sign
 * impossible to type. It is converted once, on submit.
 */

export type DealFormState = {
  name: string;
  value: string;
  probability: number;
  expectedClose: string;
  /** A user id as a string, because Select works in strings. */
  ownerId: string;
};

export const EMPTY_DEAL_FORM: DealFormState = {
  name: "",
  value: "",
  probability: 0,
  expectedClose: "",
  ownerId: "",
};

export const UNASSIGNED = "unassigned";

export default function DealFields({
  idPrefix,
  form,
  members,
  disabled,
  nameError,
  onChange,
}: {
  idPrefix: string;
  form: DealFormState;
  members: Member[];
  disabled?: boolean;
  nameError?: string | null;
  onChange: <K extends keyof DealFormState>(
    key: K,
    value: DealFormState[K],
  ) => void;
}) {
  return (
    <>
      <Field
        label="Deal name"
        htmlFor={`${idPrefix}-name`}
        required
        error={nameError ?? undefined}
      >
        <Input
          id={`${idPrefix}-name`}
          value={form.name}
          onChange={(event) => onChange("name", event.target.value)}
          placeholder="Platform licence — 2027"
          autoComplete="off"
          disabled={disabled}
          aria-invalid={nameError ? true : undefined}
          className="aria-invalid:border-danger"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Value" htmlFor={`${idPrefix}-value`}>
          <div className="relative">
            <span
              aria-hidden
              className="text-subtle pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[14px] leading-none"
            >
              $
            </span>
            <Input
              id={`${idPrefix}-value`}
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={form.value}
              onChange={(event) => onChange("value", event.target.value)}
              placeholder="50000"
              disabled={disabled}
              className="pl-6 tabular-nums"
            />
          </div>
        </Field>

        <Field label="Expected close" htmlFor={`${idPrefix}-close`}>
          <Input
            id={`${idPrefix}-close`}
            type="date"
            value={form.expectedClose}
            onChange={(event) => onChange("expectedClose", event.target.value)}
            disabled={disabled}
            className="tabular-nums"
          />
        </Field>
      </div>

      <Field label="Owner" htmlFor={`${idPrefix}-owner`}>
        <Select
          value={form.ownerId || UNASSIGNED}
          onValueChange={(value) =>
            onChange("ownerId", value === UNASSIGNED ? "" : value)
          }
          disabled={disabled}
        >
          <SelectTrigger id={`${idPrefix}-owner`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {/*
              An explicit entry rather than an empty one: Radix treats "" as
              "nothing chosen" and will not render it as a selectable option,
              so without this there is no way back to unassigned.
            */}
            <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
            {members.map((member) => (
              <SelectItem key={member.id} value={String(member.id)}>
                <span className="flex items-center gap-2">
                  <Avatar src={member.avatarUrl} alt="" name={member.name} />
                  {member.name}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field
        label="Win probability"
        htmlFor={`${idPrefix}-probability`}
        trailing={
          <span className="caption-style text-foreground tabular-nums">
            {form.probability}%
          </span>
        }
      >
        <div className="flex flex-col gap-3">
          <Slider
            id={`${idPrefix}-probability`}
            aria-label="Win probability"
            min={0}
            max={100}
            step={1}
            value={[form.probability]}
            disabled={disabled}
            onValueChange={([value]) => onChange("probability", value ?? 0)}
          />
          <SegmentBar
            percent={form.probability}
            segments={40}
            size="compact"
            className="w-full"
          />
        </div>
      </Field>
    </>
  );
}
