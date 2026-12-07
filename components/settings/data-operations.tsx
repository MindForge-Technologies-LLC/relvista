"use client";
import { useId, useState, useTransition } from "react";
import {
  mergeRecordsAction,
  closureRequestAction,
} from "@/app/actions/data-operations";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import FormChoice from "@/components/_common/form-choice";
export default function DataOperations({
  companies,
  contacts,
  workspace,
  owner,
  pendingClosure,
  canEdit,
}: {
  companies: { id: number; name: string }[];
  contacts: { id: number; name: string }[];
  workspace: string;
  owner: boolean;
  pendingClosure: boolean;
  canEdit: boolean;
}) {
  const [kind, setKind] = useState<"companies" | "contacts">("companies"),
    [source, setSource] = useState("none"),
    [target, setTarget] = useState("none"),
    [confirmation, setConfirmation] = useState(""),
    [reason, setReason] = useState(""),
    [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const prefix = useId();
  const choices = [
    { value: "none", label: "Choose a record" },
    ...(kind === "companies" ? companies : contacts).map((r) => ({
      value: String(r.id),
      label: `${r.name} (#${r.id})`,
    })),
  ];
  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      try {
        const r = await fn();
        setMessage(r.ok ? "Saved." : (r.error ?? "Could not save."));
      } catch {
        setMessage("Could not save. Reload and try again.");
      }
    });
  }
  return (
    <div className="max-w-2xl space-y-8">
      {canEdit && (
        <div className="space-y-4">
          <h3 className="eyebrow-style">Merge duplicates</h3>
          <p className="text-subtle text-sm">
            The target keeps its fields. Related deals, tasks and contacts move
            to it. The source is archived with a permanent merge record;
            original activity entries remain intact.
          </p>
          <FormChoice
            label="Record type"
            value={kind}
            disabled={pending}
            onChange={(v) => {
              setKind(v as typeof kind);
              setSource("none");
              setTarget("none");
            }}
            options={[
              { value: "companies", label: "Accounts" },
              { value: "contacts", label: "Contacts" },
            ]}
          />
          <FormChoice
            label="Source to archive"
            disabled={pending}
            value={source}
            onChange={setSource}
            options={choices}
          />
          <FormChoice
            label="Target to keep"
            disabled={pending}
            value={target}
            onChange={setTarget}
            options={choices}
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={
              pending ||
              source === target ||
              source === "none" ||
              target === "none"
            }
            onClick={() =>
              run(() =>
                mergeRecordsAction(kind, Number(source), Number(target)),
              )
            }
          >
            Merge into target
          </Button>
        </div>
      )}
      {owner && (
        <div className="border-border space-y-4 border-t pt-6">
          <h3 className="eyebrow-style">
            Workspace closure and erasure request
          </h3>
          <p className="text-subtle text-sm">
            Export your records first. This starts a review of erasure, billing
            and retention; it does not immediately delete records or cancel a
            Stripe subscription. Manage subscription cancellation in Billing.
          </p>
          <Field
            label={`Type “${workspace}” to confirm`}
            htmlFor={`${prefix}-confirmation`}
          >
            <Input
              id={`${prefix}-confirmation`}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </Field>
          <Field
            label="Reason or erasure instructions"
            htmlFor={`${prefix}-reason`}
          >
            <Textarea
              id={`${prefix}-reason`}
              value={reason}
              maxLength={2000}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Button
            variant="secondary"
            size="sm"
            disabled={pending || confirmation !== workspace}
            onClick={() =>
              run(() =>
                closureRequestAction(confirmation, reason, pendingClosure),
              )
            }
          >
            {pendingClosure
              ? "Cancel pending request"
              : "Request closure and erasure review"}
          </Button>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
