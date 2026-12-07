"use client";
import { useEffect, useId, useState, useTransition } from "react";
import {
  readCustomFieldsAction,
  saveCustomFieldsAction,
} from "@/app/actions/custom-fields";
import type { CustomField, FieldEntity } from "@/lib/custom-fields";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import FormChoice from "./form-choice";
export default function CustomFields({
  entity,
  record,
  canEdit,
}: {
  entity: FieldEntity;
  record: number;
  canEdit: boolean;
}) {
  const [fields, setFields] = useState<CustomField[]>([]),
    [message, setMessage] = useState(""),
    [pending, start] = useTransition();
  const prefix = useId();
  useEffect(() => {
    let active = true;
    readCustomFieldsAction(entity, record)
      .then((rows) => {
        if (active) setFields(rows);
      })
      .catch(() => {
        if (active) setMessage("Could not load custom fields.");
      });
    return () => {
      active = false;
    };
  }, [entity, record]);
  function update(id: number, value: CustomField["value"]) {
    setFields(fields.map((f) => (f.id === id ? { ...f, value } : f)));
  }
  if (!fields.length)
    return message ? (
      <p role="alert" className="text-sm">
        {message}
      </p>
    ) : null;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await saveCustomFieldsAction(
              entity,
              record,
              fields.map((f) => ({
                fieldId: f.id,
                revision: f.revision,
                value: f.value,
              })),
            );
            setMessage(r.ok ? "Saved." : r.error);
            if (r.ok) setFields(await readCustomFieldsAction(entity, record));
          } catch {
            setMessage("Could not save custom fields.");
          }
        });
      }}
    >
      <h3 className="eyebrow-style">Custom fields</h3>
      <fieldset
        disabled={!canEdit || pending}
        className="grid gap-4 sm:grid-cols-2"
      >
        {fields.map((f) =>
          f.kind === "boolean" || f.kind === "choice" ? (
            <FormChoice
              key={f.id}
              label={f.name}
              disabled={!canEdit || pending}
              value={f.value === null ? "none" : `value:${String(f.value)}`}
              onChange={(v) =>
                update(
                  f.id,
                  v === "none"
                    ? null
                    : f.kind === "boolean"
                      ? v === "value:true"
                      : v.slice(6),
                )
              }
              options={[
                { value: "none", label: "Not set" },
                ...(f.kind === "boolean" ? ["true", "false"] : f.options).map(
                  (v) => ({ value: `value:${v}`, label: v }),
                ),
              ]}
            />
          ) : (
            <Field key={f.id} label={f.name} htmlFor={`${prefix}-${f.id}`}>
              <Input
                id={`${prefix}-${f.id}`}
                type={f.kind === "date" ? "date" : "text"}
                inputMode={f.kind === "number" ? "decimal" : "text"}
                maxLength={2000}
                value={String(f.value ?? "")}
                onChange={(e) => update(f.id, e.target.value || null)}
              />
            </Field>
          ),
        )}
        <Button type="submit" variant="secondary" size="sm">
          Save custom fields
        </Button>
      </fieldset>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </form>
  );
}
