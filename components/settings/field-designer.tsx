"use client";
import { useId, useState, useTransition } from "react";
import { createCustomFieldAction } from "@/app/actions/custom-fields";
import type { FieldEntity, FieldKind } from "@/lib/custom-fields";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import FormChoice from "@/components/_common/form-choice";
export default function FieldDesigner() {
  const [entity, setEntity] = useState<FieldEntity>("companies"),
    [kind, setKind] = useState<FieldKind>("text"),
    [name, setName] = useState(""),
    [options, setOptions] = useState(""),
    [message, setMessage] = useState(""),
    [pending, start] = useTransition();
  const prefix = useId();
  return (
    <form
      className="max-w-lg space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await createCustomFieldAction(
              entity,
              name,
              kind,
              kind === "choice"
                ? options
                    .split("\n")
                    .map((v) => v.trim())
                    .filter(Boolean)
                : [],
            );
            setMessage(r.ok ? "Field created." : r.error);
            if (r.ok) setName("");
          } catch {
            setMessage("Could not create field.");
          }
        });
      }}
    >
      <FormChoice
        label="Record type"
        value={entity}
        disabled={pending}
        onChange={(v) => setEntity(v as FieldEntity)}
        options={["companies", "contacts", "deals"].map((v) => ({
          value: v,
          label: v,
        }))}
      />
      <Field label="Field name" htmlFor={`${prefix}-name`}>
        <Input
          id={`${prefix}-name`}
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <FormChoice
        label="Type"
        value={kind}
        disabled={pending}
        onChange={(v) => setKind(v as FieldKind)}
        options={["text", "number", "date", "boolean", "choice"].map((v) => ({
          value: v,
          label: v,
        }))}
      />
      {kind === "choice" && (
        <Field label="Choices, one per line" htmlFor={`${prefix}-options`}>
          <Textarea
            id={`${prefix}-options`}
            value={options}
            onChange={(e) => setOptions(e.target.value)}
          />
        </Field>
      )}
      <Button type="submit" variant="primary" size="sm" disabled={pending}>
        Create field
      </Button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </form>
  );
}
