"use client";
import { useId, useState, useTransition } from "react";
import {
  createSequenceAction,
  enrollSequenceAction,
  sequenceStateAction,
  stopEnrollmentAction,
} from "@/app/actions/sequences";
import type { SequenceStep } from "@/lib/db/sequences";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import FormChoice from "@/components/_common/form-choice";
import { Checkbox } from "@/components/_ui/checkbox";
export default function SequenceManager({
  sequences,
  contacts,
  enrollments,
  canManage,
  canEdit,
}: {
  sequences: {
    id: number;
    name: string;
    paused: boolean;
    steps: SequenceStep[];
  }[];
  contacts: { id: number; name: string }[];
  enrollments: {
    id: number;
    sequence: string;
    contact: string;
    status: string;
    step: number;
  }[];
  canManage: boolean;
  canEdit: boolean;
}) {
  const [name, setName] = useState(""),
    [steps, setSteps] = useState<SequenceStep[]>([
      { subject: "", body: "", delayDays: 0 },
    ]),
    [sequence, setSequence] = useState("none"),
    [contact, setContact] = useState("none"),
    [evidence, setEvidence] = useState(""),
    [consent, setConsent] = useState(false),
    [message, setMessage] = useState("");
  const [pending, start] = useTransition(),
    prefix = useId();
  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      try {
        const r = await fn();
        setMessage(r.ok ? "Saved." : (r.error ?? "Could not save."));
      } catch {
        setMessage("Could not save sequence.");
      }
    });
  }
  function patch(i: number, p: Partial<SequenceStep>) {
    setSteps(steps.map((s, n) => (n === i ? { ...s, ...p } : s)));
  }
  return (
    <div className="max-w-3xl space-y-8">
      {canManage && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => createSequenceAction(name, steps));
          }}
        >
          <Field label="New sequence name" htmlFor={`${prefix}-name`}>
            <Input
              id={`${prefix}-name`}
              required
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {steps.map((s, i) => (
            <fieldset
              key={i}
              disabled={pending}
              className="border-border space-y-3 rounded-lg border p-4"
            >
              <legend className="text-sm">Step {i + 1}</legend>
              <Field
                label="Days after enrollment or previous email"
                htmlFor={`${prefix}-delay-${i}`}
              >
                <Input
                  id={`${prefix}-delay-${i}`}
                  type="number"
                  min={0}
                  max={365}
                  step={1}
                  value={s.delayDays}
                  onChange={(e) =>
                    patch(i, { delayDays: Number(e.target.value) })
                  }
                />
              </Field>
              <Field label="Subject" htmlFor={`${prefix}-subject-${i}`}>
                <Input
                  id={`${prefix}-subject-${i}`}
                  required
                  maxLength={200}
                  value={s.subject}
                  onChange={(e) => patch(i, { subject: e.target.value })}
                />
              </Field>
              <Field label="Message" htmlFor={`${prefix}-body-${i}`}>
                <Textarea
                  id={`${prefix}-body-${i}`}
                  required
                  maxLength={10000}
                  value={s.body}
                  onChange={(e) => patch(i, { body: e.target.value })}
                />
              </Field>
            </fieldset>
          ))}
          <div className="flex gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pending || steps.length >= 10}
              onClick={() =>
                setSteps([...steps, { subject: "", body: "", delayDays: 3 }])
              }
            >
              Add step
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={pending}
            >
              Create paused sequence
            </Button>
          </div>
          <p className="text-subtle text-sm">
            Steps are fixed after creation to preserve what enrolled contacts
            were promised. Create a new sequence for revised messages.
          </p>
        </form>
      )}
      <h3 className="eyebrow-style">Sequences</h3>
      {sequences.map((s) => (
        <div
          key={s.id}
          className="border-border flex items-center justify-between gap-4 border-b py-3 text-sm"
        >
          <span>
            {s.name} · {s.steps.length} steps · {s.paused ? "Paused" : "Active"}
          </span>
          {canManage && (
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => run(() => sequenceStateAction(s.id, !s.paused))}
            >
              {s.paused ? "Activate" : "Pause"}
            </Button>
          )}
        </div>
      ))}
      {canEdit && (
        <fieldset disabled={pending} className="space-y-4">
          <h3 className="eyebrow-style">Enroll a consenting contact</h3>
          <FormChoice
            label="Sequence"
            disabled={pending}
            value={sequence}
            onChange={setSequence}
            options={[
              { value: "none", label: "Choose sequence" },
              ...sequences.map((s) => ({ value: String(s.id), label: s.name })),
            ]}
          />
          <FormChoice
            label="Contact"
            disabled={pending}
            value={contact}
            onChange={setContact}
            options={[
              { value: "none", label: "Choose contact" },
              ...contacts.map((c) => ({ value: String(c.id), label: c.name })),
            ]}
          />
          <Field label="Consent source and date" htmlFor={`${prefix}-evidence`}>
            <Input
              id={`${prefix}-evidence`}
              value={evidence}
              maxLength={1000}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </Field>
          <div className="flex items-center gap-3">
            <Checkbox
              id={`${prefix}-consent`}
              checked={consent}
              onCheckedChange={(v) => setConsent(v === true)}
            />
            <label htmlFor={`${prefix}-consent`} className="text-sm">
              This contact explicitly agreed to receive these emails.
            </label>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={!consent || pending}
            onClick={() =>
              run(() =>
                enrollSequenceAction(
                  Number(sequence),
                  Number(contact),
                  evidence,
                  consent,
                ),
              )
            }
          >
            Enroll contact
          </Button>
        </fieldset>
      )}
      <h3 className="eyebrow-style">Enrollments</h3>
      <p className="text-subtle text-sm">
        Replies to the dedicated sequence reply address stop follow-ups when
        inbound email is configured. Automatic replies are ignored. Use Mark
        replied for responses received elsewhere or when inbound email is
        unavailable.
      </p>
      {enrollments.map((e) => (
        <div
          key={e.id}
          className="border-border flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"
        >
          <span>
            {e.contact} · {e.sequence} · step {e.step + 1} · {e.status}
          </span>
          {canEdit && e.status === "active" && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="subtle"
                disabled={pending}
                onClick={() => run(() => stopEnrollmentAction(e.id, "replied"))}
              >
                Mark replied
              </Button>
              <Button
                size="sm"
                variant="subtle"
                disabled={pending}
                onClick={() => run(() => stopEnrollmentAction(e.id, "stopped"))}
              >
                Stop
              </Button>
            </div>
          )}
        </div>
      ))}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
