"use client";
import { useState, useTransition } from "react";
import {
  bulkOptionsAction,
  bulkUpdateAction,
} from "@/app/actions/bulk-records";
import { BULK_FIELDS, CRM_RESOURCES, type CrmResource } from "@/lib/crm-api";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import Field from "@/components/_ui/field";
import FormChoice from "@/components/_common/form-choice";
import { Checkbox } from "@/components/_ui/checkbox";
type Row = { id: number; revision: number; name: string };
const labels: Record<string, string> = {
  owner_id: "Owner",
  segment: "Segment",
  title: "Job title",
  company_id: "Account",
  stage_id: "Stage",
  expected_close: "Expected close date",
  assignee_id: "Assignee",
  priority: "Priority",
  status: "Task status",
  due_on: "Due date",
};
export default function BulkEditor({
  initial,
  members,
  companies,
  stages,
}: {
  initial: Row[];
  members: { id: number; name: string }[];
  companies: { id: number; name: string }[];
  stages: { id: number; name: string }[];
}) {
  const [resource, setResource] = useState<CrmResource>("companies"),
    [rows, setRows] = useState(initial),
    [selected, setSelected] = useState<number[]>([]),
    [field, setField] = useState("owner_id"),
    [value, setValue] = useState("none"),
    [after, setAfter] = useState(0),
    [message, setMessage] = useState(""),
    [pending, start] = useTransition();
  function load(r: CrmResource, cursor = 0) {
    start(async () => {
      try {
        const result = await bulkOptionsAction(r, cursor);
        if (result.ok) {
          setResource(r);
          setRows(result.rows);
          setSelected([]);
          setAfter(cursor);
          setField(BULK_FIELDS[r][0]);
          setValue(BULK_FIELDS[r][0] === "title" ? "" : "none");
        } else setMessage(result.error);
      } catch {
        setMessage("Could not load records.");
      }
    });
  }
  const choices =
    field === "owner_id" || field === "assignee_id"
      ? members
      : field === "company_id"
        ? companies
        : field === "stage_id"
          ? stages
          : null;
  const enums =
    field === "priority"
      ? ["low", "normal", "high", "urgent"]
      : field === "status"
        ? ["todo", "in_progress", "blocked", "done"]
        : null;
  return (
    <div className="max-w-4xl space-y-5">
      <FormChoice
        label="Record type"
        value={resource}
        onChange={(v) => load(v as CrmResource)}
        disabled={pending}
        options={CRM_RESOURCES.map((v) => ({ value: v, label: v }))}
      />
      <div className="grid gap-6 md:grid-cols-2">
        <section className="space-y-3">
          <p className="text-subtle text-sm">
            Select up to 100 records from this page.
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() =>
              setSelected(
                selected.length === rows.length ? [] : rows.map((r) => r.id),
              )
            }
          >
            {selected.length === rows.length
              ? "Clear selection"
              : "Select page"}
          </Button>
          <div className="border-border max-h-96 space-y-2 overflow-auto rounded-lg border p-3">
            {rows.map((row) => (
              <label key={row.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={selected.includes(row.id)}
                  disabled={pending}
                  onCheckedChange={(checked) =>
                    setSelected((old) =>
                      checked
                        ? [...old, row.id]
                        : old.filter((v) => v !== row.id),
                    )
                  }
                />
                {row.name}
              </label>
            ))}
            {!rows.length && (
              <p className="text-subtle text-sm">No records on this page.</p>
            )}
          </div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={pending || after === 0}
              onClick={() => load(resource)}
            >
              First page
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={pending || rows.length < 100}
              onClick={() => load(resource, rows[rows.length - 1].id)}
            >
              Next page
            </Button>
          </div>
        </section>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const next = choices
              ? value === "none"
                ? null
                : Number(value)
              : enums
                ? value
                : value || null;
            start(async () => {
              try {
                const result = await bulkUpdateAction(
                  resource,
                  rows
                    .filter((r) => selected.includes(r.id))
                    .map(({ id, revision }) => ({ id, revision })),
                  field,
                  next,
                );
                setMessage(
                  result.ok ? `${result.count} records updated.` : result.error,
                );
                if (result.ok) {
                  const fresh = await bulkOptionsAction(resource, after);
                  if (fresh.ok) setRows(fresh.rows);
                  setSelected([]);
                }
              } catch {
                setMessage(
                  "Could not apply the batch. Reload before retrying.",
                );
              }
            });
          }}
        >
          <FormChoice
            label="Field to update"
            value={field}
            disabled={pending}
            onChange={(v) => {
              setField(v);
              setValue(
                v === "status"
                  ? "todo"
                  : v === "priority"
                    ? "normal"
                    : [
                          "owner_id",
                          "assignee_id",
                          "company_id",
                          "stage_id",
                        ].includes(v)
                      ? "none"
                      : "",
              );
            }}
            options={BULK_FIELDS[resource].map((v) => ({
              value: v,
              label: labels[v],
            }))}
          />
          {choices ? (
            <FormChoice
              label="New value"
              value={value}
              disabled={pending}
              onChange={setValue}
              options={[
                {
                  value: "none",
                  label:
                    field === "stage_id"
                      ? "Choose a stage"
                      : "Unassigned / clear",
                },
                ...choices.map((v) => ({ value: String(v.id), label: v.name })),
              ]}
            />
          ) : enums ? (
            <FormChoice
              label="New value"
              value={value}
              disabled={pending}
              onChange={setValue}
              options={enums.map((v) => ({ value: v, label: v }))}
            />
          ) : (
            <Field
              label="New value (blank clears it)"
              htmlFor="bulk-record-value"
            >
              <Input
                id="bulk-record-value"
                value={value}
                disabled={pending}
                type={
                  field === "expected_close" || field === "due_on"
                    ? "date"
                    : "text"
                }
                maxLength={200}
                onChange={(e) => setValue(e.target.value)}
              />
            </Field>
          )}
          <p className="text-subtle text-sm">
            Every selected record must still match its loaded revision. An
            invalid or changed record cancels the entire batch.
          </p>
          <Button
            type="submit"
            variant="primary"
            disabled={pending || !selected.length}
          >
            Apply to {selected.length} records
          </Button>
        </form>
      </div>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
