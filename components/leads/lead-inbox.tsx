"use client";
import EmptyState from "@/components/_common/empty-state";
import { useId, useState, useTransition } from "react";
import type { Lead, LeadInput } from "@/lib/db/leads";
import { saveLeadAction, convertLeadAction } from "@/app/actions/leads";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import FormChoice from "@/components/_common/form-choice";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/_ui/dialog";
const empty: LeadInput = {
  name: "",
  email: "",
  companyName: "",
  source: "Manual",
  notes: "",
  ownerId: null,
  status: "new",
};
export default function LeadInbox({
  leads,
  members,
  stages,
  canEdit,
}: {
  leads: Lead[];
  members: { id: number; name: string }[];
  stages: { id: number; name: string }[];
  canEdit: boolean;
}) {
  const [selected, setSelected] = useState<Lead | null>(null),
    [open, setOpen] = useState(false),
    [input, setInput] = useState<LeadInput>(empty),
    [error, setError] = useState("");
  const [pending, start] = useTransition();
  const prefix = useId();
  const [stage, setStage] = useState(String(stages[0]?.id ?? "none")),
    [value, setValue] = useState("0.00");
  function edit(lead: Lead | null) {
    setSelected(lead);
    setInput(
      lead
        ? {
            ...lead,
            status: lead.status === "converted" ? "qualified" : lead.status,
          }
        : empty,
    );
    setError("");
    setOpen(true);
  }
  function run(work: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      try {
        const r = await work();
        if (r.ok) setOpen(false);
        else setError(r.error ?? "Could not save.");
      } catch {
        setError("Could not save. Try again.");
      }
    });
  }
  return (
    <div className="space-y-4">
      {canEdit && (
        <Button size="sm" variant="primary" onClick={() => edit(null)}>
          New lead
        </Button>
      )}
      {leads.length === 0 && (
        <EmptyState title="No leads here">
          An enquiry lands here before it is worth a deal: who it is, where it
          came from, and who owns it. Add one with New lead, or publish a hosted
          form in Settings and let them arrive on their own. Qualifying one and
          converting it creates the account, contact and deal together.
        </EmptyState>
      )}
      {/* Cells never wrap, so on a phone this table is wider than the
         screen. It scrolls inside its own box, as the report tables do,
         rather than dragging the whole page and its filters sideways. */}
      <div className="overflow-x-auto">
        <Table className={leads.length === 0 ? "hidden" : undefined}>
          <TableHeader>
            <TableRow>
              {["Person", "Account", "Source", "Status", "Owner", ""].map(
                (h) => (
                  <TableHead key={h}>{h}</TableHead>
                ),
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {leads.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  {l.name}
                  <div className="text-subtle">{l.email}</div>
                </TableCell>
                <TableCell>{l.companyName || "—"}</TableCell>
                <TableCell>{l.source}</TableCell>
                <TableCell>
                  {/* Stored lowercase; read as a word. */}
                  {l.status[0]!.toUpperCase() + l.status.slice(1)}
                </TableCell>
                <TableCell>
                  {members.find((m) => m.id === l.ownerId)?.name ??
                    "Unassigned"}
                </TableCell>
                <TableCell>
                  {l.dealId ? (
                    <Button
                      href={`/deals/${l.dealId}`}
                      size="sm"
                      variant="subtle"
                    >
                      Open deal
                    </Button>
                  ) : (
                    <Button
                      disabled={!canEdit}
                      size="sm"
                      variant="subtle"
                      onClick={() => edit(l)}
                    >
                      Review
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selected ? "Review lead" : "New lead"}</DialogTitle>
            <DialogDescription>
              Record source, qualification and ownership before conversion.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() =>
                saveLeadAction(
                  input,
                  selected
                    ? { id: selected.id, revision: selected.revision }
                    : undefined,
                ),
              );
            }}
          >
            <fieldset disabled={pending} className="space-y-4 px-6 py-5">
              {(
                [
                  ["name", "Person"],
                  ["email", "Email"],
                  ["companyName", "Account"],
                  ["source", "Source"],
                ] as const
              ).map(([key, label]) => (
                <Field key={key} label={label} htmlFor={`${prefix}-${key}`}>
                  <Input
                    id={`${prefix}-${key}`}
                    type={key === "email" ? "email" : "text"}
                    maxLength={key === "email" ? 320 : 200}
                    required={key === "name" || key === "source"}
                    value={input[key]}
                    onChange={(e) =>
                      setInput({ ...input, [key]: e.target.value })
                    }
                  />
                </Field>
              ))}
              <FormChoice
                label="Owner"
                disabled={pending}
                value={String(input.ownerId ?? "none")}
                onChange={(v) =>
                  setInput({
                    ...input,
                    ownerId: v === "none" ? null : Number(v),
                  })
                }
                options={[
                  { value: "none", label: "Unassigned" },
                  ...members.map((m) => ({
                    value: String(m.id),
                    label: m.name,
                  })),
                ]}
              />
              <FormChoice
                label="Qualification"
                disabled={pending}
                value={input.status}
                onChange={(v) =>
                  setInput({ ...input, status: v as LeadInput["status"] })
                }
                options={["new", "qualified", "disqualified"].map((v) => ({
                  value: v,
                  label: v,
                }))}
              />
              <Field label="Qualification notes" htmlFor={`${prefix}-notes`}>
                <Textarea
                  id={`${prefix}-notes`}
                  maxLength={10000}
                  value={input.notes}
                  onChange={(e) =>
                    setInput({ ...input, notes: e.target.value })
                  }
                />
              </Field>
              {selected?.status === "qualified" && (
                <div className="border-border space-y-3 border-t pt-4">
                  <FormChoice
                    label="Conversion stage"
                    disabled={pending}
                    value={stage}
                    onChange={setStage}
                    options={stages.map((s) => ({
                      value: String(s.id),
                      label: s.name,
                    }))}
                  />
                  <Field label="Deal value (USD)" htmlFor={`${prefix}-value`}>
                    <Input
                      id={`${prefix}-value`}
                      inputMode="decimal"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                    />
                  </Field>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      run(() =>
                        convertLeadAction(
                          selected.id,
                          selected.revision,
                          Number(stage),
                          value,
                        ),
                      )
                    }
                  >
                    Convert saved lead to deal
                  </Button>
                  <p className="text-subtle text-xs">
                    Save any changes before converting. Matching accounts and
                    email contacts are reused.
                  </p>
                </div>
              )}
            </fieldset>
            <DialogFooter>
              {error && (
                <p role="alert" className="text-danger text-sm">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={pending} variant="primary">
                {pending ? "Saving…" : "Save lead"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
