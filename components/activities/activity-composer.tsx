"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordConversationAction } from "@/app/actions/conversations";
import type {
  conversationOptions,
  ConversationInput,
} from "@/lib/db/conversations";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
export default function ActivityComposer({
  options,
  dealId,
  canEdit,
}: {
  options: Awaited<ReturnType<typeof conversationOptions>>;
  dealId: number | null;
  canEdit: boolean;
}) {
  const prefix = useId();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [input, setInput] = useState<Omit<ConversationInput, "occurredAt">>({
    companyId: options.deals.find((d) => d.id === dealId)?.companyId ?? null,
    dealId,
    contactId: null,
    kind: "note",
    subject: "",
    body: "",
  });
  const [time, setTime] = useState("");
  function choice(
    label: string,
    key: "companyId" | "contactId" | "dealId",
    values: { id: number; name: string }[],
  ) {
    return (
      <Field label={label} htmlFor={`${prefix}-${key}`}>
        <Select
          disabled={pending || !canEdit}
          value={String(input[key] ?? "none")}
          onValueChange={(v) =>
            setInput({
              ...input,
              [key]: v === "none" ? null : Number(v),
              ...(key === "companyId" ? { dealId: null, contactId: null } : {}),
            })
          }
        >
          <SelectTrigger id={`${prefix}-${key}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            {values.map((v) => (
              <SelectItem key={v.id} value={String(v.id)}>
                {v.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const result = await recordConversationAction({
              ...input,
              occurredAt: time
                ? new Date(time).toISOString()
                : new Date().toISOString(),
            });
            if (result.ok) {
              router.push("/activities");
              router.refresh();
            } else setError(result.error);
          } catch {
            setError(
              "Could not record the activity. Check the fields and try again.",
            );
          }
        });
      }}
    >
      <fieldset disabled={pending || !canEdit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {choice("Account", "companyId", options.companies)}
          {choice(
            "Deal",
            "dealId",
            options.deals.filter(
              (d) => !input.companyId || d.companyId === input.companyId,
            ),
          )}
          {choice(
            "Contact",
            "contactId",
            options.contacts.filter(
              (c) => !input.companyId || c.companyId === input.companyId,
            ),
          )}
          <Field label="Type" htmlFor={`${prefix}-kind`}>
            <Select
              disabled={pending || !canEdit}
              value={input.kind}
              onValueChange={(kind) =>
                setInput({ ...input, kind: kind as ConversationInput["kind"] })
              }
            >
              <SelectTrigger id={`${prefix}-kind`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["call", "meeting", "note"].map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field label="Subject" htmlFor={`${prefix}-subject`} required>
          <Input
            id={`${prefix}-subject`}
            required
            maxLength={200}
            value={input.subject}
            onChange={(e) => setInput({ ...input, subject: e.target.value })}
          />
        </Field>
        <Field label="Notes" htmlFor={`${prefix}-body`}>
          <Textarea
            id={`${prefix}-body`}
            rows={6}
            maxLength={10000}
            value={input.body}
            onChange={(e) => setInput({ ...input, body: e.target.value })}
          />
        </Field>
        <Field
          label="When it happened (your local time; blank means now)"
          htmlFor={`${prefix}-time`}
        >
          <Input
            id={`${prefix}-time`}
            type="datetime-local"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </Field>
        <p className="text-subtle text-sm">
          Recorded conversations are permanent. Add a follow-up note to correct
          an earlier entry.
        </p>
        <Button type="submit" variant="primary">
          {pending ? "Recording…" : "Record activity"}
        </Button>
      </fieldset>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
    </form>
  );
}
