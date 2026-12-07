"use client";
import { useRef, useState, useTransition } from "react";
import { mailboxOperationAction } from "@/app/actions/mailboxes";
import type { MailboxOperation } from "@/lib/mailbox-operations";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import Field from "@/components/_ui/field";
import FormChoice from "@/components/_common/form-choice";
export type EditableEvent = {
  id: number;
  provider: string;
  subject: string;
  occurredAt: string;
  endsAt: string | null;
  etag: string | null;
};
export default function MailboxComposer({
  providers,
  events,
  operations,
}: {
  providers: string[];
  events: EditableEvent[];
  operations: {
    id: string;
    kind: string;
    status: string;
    error: string | null;
  }[];
}) {
  const [provider, setProvider] = useState(providers[0] ?? "none"),
    [kind, setKind] = useState<MailboxOperation["kind"]>("send"),
    [eventId, setEventId] = useState("none"),
    [to, setTo] = useState(""),
    [subject, setSubject] = useState(""),
    [body, setBody] = useState(""),
    [startAt, setStart] = useState(""),
    [endAt, setEnd] = useState(""),
    [message, setMessage] = useState(""),
    [pending, run] = useTransition();
  const key = useRef<string | null>(null);
  const selected = events.find(
    (e) => String(e.id) === eventId && e.provider === provider,
  );
  return (
    <section className="border-border max-w-2xl space-y-4 rounded-xl border p-5">
      <h3 className="eyebrow-style">Send email and manage calendar</h3>
      {!providers.length ? (
        <p className="text-subtle text-sm">
          Authorize sending and calendar editing on a connection to enable these
          actions.
        </p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            let input: MailboxOperation;
            if (kind === "send") input = { kind, to, subject, body };
            else if (kind === "delete_event") {
              if (!selected?.etag) return;
              input = { kind, itemId: selected.id, etag: selected.etag };
            } else {
              if (!startAt || !endAt) return;
              const dates = {
                subject,
                start: new Date(startAt + "Z").toISOString(),
                end: new Date(endAt + "Z").toISOString(),
              };
              if (kind === "update_event") {
                if (!selected?.etag) return;
                input = {
                  kind,
                  itemId: selected.id,
                  etag: selected.etag,
                  ...dates,
                };
              } else input = { kind, ...dates };
            }
            key.current ??= crypto.randomUUID();
            run(async () => {
              try {
                const result = await mailboxOperationAction(
                  provider,
                  key.current!,
                  input,
                );
                setMessage(
                  result.ok
                    ? "Provider accepted the operation. Sync to refresh calendar entries."
                    : (result.error ?? "Could not confirm operation."),
                );
              } catch {
                setMessage(
                  "Could not confirm the outcome. Check your provider before starting another operation.",
                );
              }
            });
          }}
        >
          <FormChoice
            label="Connection"
            value={provider}
            disabled={pending}
            onChange={(v) => {
              setProvider(v);
              setEventId("none");
              key.current = null;
            }}
            options={providers.map((v) => ({
              value: v,
              label: v === "google" ? "Google Workspace" : "Microsoft 365",
            }))}
          />
          <FormChoice
            label="Action"
            value={kind}
            disabled={pending}
            onChange={(v) => {
              setKind(v as typeof kind);
              key.current = null;
              setMessage("");
            }}
            options={[
              { value: "send", label: "Send email" },
              { value: "create_event", label: "Create calendar event" },
              { value: "update_event", label: "Update calendar event" },
              { value: "delete_event", label: "Delete calendar event" },
            ]}
          />
          {kind === "send" && (
            <Field label="Recipient email" htmlFor="mailbox-to">
              <Input
                id="mailbox-to"
                type="email"
                required
                disabled={pending}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </Field>
          )}
          {(kind === "update_event" || kind === "delete_event") && (
            <FormChoice
              label="Calendar event"
              value={eventId}
              disabled={pending}
              onChange={(v) => {
                setEventId(v);
                key.current = null;
                const event = events.find((e) => String(e.id) === v);
                if (event) {
                  setSubject(event.subject);
                  setStart(
                    new Date(event.occurredAt).toISOString().slice(0, 16),
                  );
                  setEnd(
                    event.endsAt
                      ? new Date(event.endsAt).toISOString().slice(0, 16)
                      : "",
                  );
                }
              }}
              options={[
                { value: "none", label: "Choose a synced event" },
                ...events
                  .filter((e) => e.provider === provider && e.etag)
                  .map((e) => ({ value: String(e.id), label: e.subject })),
              ]}
            />
          )}
          {kind !== "delete_event" && (
            <Field label="Subject" htmlFor="mailbox-subject">
              <Input
                id="mailbox-subject"
                required
                maxLength={200}
                disabled={pending}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </Field>
          )}
          {kind === "send" ? (
            <Field label="Message" htmlFor="mailbox-body">
              <Textarea
                id="mailbox-body"
                required
                maxLength={20000}
                disabled={pending}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Field>
          ) : (
            kind !== "delete_event" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start (UTC)" htmlFor="mailbox-start">
                  <Input
                    id="mailbox-start"
                    type="datetime-local"
                    required
                    value={startAt}
                    disabled={pending}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </Field>
                <Field label="End (UTC)" htmlFor="mailbox-end">
                  <Input
                    id="mailbox-end"
                    type="datetime-local"
                    required
                    value={endAt}
                    disabled={pending}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </Field>
              </div>
            )
          )}
          <p className="text-subtle text-sm">
            This changes your connected mailbox or primary calendar. Existing
            event participants may receive provider notifications. Entries
            remain private unless shared into CRM history.
          </p>
          <div className="flex gap-2">
            <Button
              variant="primary"
              type="submit"
              disabled={
                pending ||
                ((kind === "update_event" || kind === "delete_event") &&
                  !selected?.etag)
              }
            >
              {kind === "send"
                ? "Send email"
                : kind === "delete_event"
                  ? "Delete selected event"
                  : "Save calendar event"}
            </Button>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => {
                key.current = null;
                setMessage("Ready for a new operation.");
              }}
            >
              New operation
            </Button>
          </div>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </form>
      )}
      <h4 className="text-sm font-medium">Recent operations</h4>
      {operations.map((o) => (
        <p key={o.id} className="text-subtle text-sm">
          {o.kind} · {o.status === "sent" ? "Accepted by provider" : o.status}{" "}
          {o.error && `· ${o.error}`}
        </p>
      ))}
    </section>
  );
}
