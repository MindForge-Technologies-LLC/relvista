"use client";
import { useId, useState, useTransition } from "react";
import {
  saveLeadFormAction,
  publishLeadFormAction,
} from "@/app/actions/lead-forms";
import type { LeadForm, LeadFormInput } from "@/lib/lead-forms";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import FormChoice from "@/components/_common/form-choice";
const blank: LeadFormInput = {
  title: "Talk to our team",
  description: "Tell us what you are working on.",
  source: "Website enquiry",
  ownerId: null,
  showCompany: true,
  showNotes: true,
  privacyUrl: "",
  successMessage: "Thank you. Your enquiry has been received.",
};
export default function FormBuilder({
  forms,
  members,
  canEdit,
  configured,
}: {
  forms: LeadForm[];
  members: { id: number; name: string }[];
  canEdit: boolean;
  configured: boolean;
}) {
  const [selected, setSelected] = useState<LeadForm | null>(null),
    [draft, setDraft] = useState<LeadFormInput>(blank),
    [message, setMessage] = useState(""),
    [pending, start] = useTransition();
  const prefix = useId();
  function choose(form: LeadForm | null) {
    setSelected(form);
    setDraft(form ?? blank);
    setMessage("");
  }
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="space-y-4">
        <h2 className="eyebrow-style">Your forms</h2>
        {!forms.length && (
          <p className="text-subtle text-sm">
            Create a form, then publish its link to collect enquiries in Leads.
          </p>
        )}
        {forms.map((f) => (
          <section
            key={f.id}
            className="border-border space-y-3 rounded-xl border p-4"
          >
            <h3 className="font-medium">{f.title}</h3>
            <p className="text-subtle text-sm">
              {f.enabled ? "Published" : "Draft / paused"} · {f.source}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={pending || !canEdit}
                onClick={() => choose(f)}
              >
                Edit
              </Button>
              {f.enabled && (
                <Button
                  size="sm"
                  variant="secondary"
                  href={`/forms/${f.publicId}`}
                >
                  Open public form
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                disabled={pending || !canEdit || (!f.enabled && !configured)}
                onClick={() =>
                  start(async () => {
                    try {
                      const r = await publishLeadFormAction(
                        f.id,
                        f.revision,
                        !f.enabled,
                      );
                      setMessage(
                        r.ok
                          ? f.enabled
                            ? "Form paused."
                            : "Form published."
                          : r.error,
                      );
                      if (r.ok) choose(null);
                    } catch {
                      setMessage("Could not update publishing.");
                    }
                  })
                }
              >
                {f.enabled ? "Pause" : "Publish"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      `${window.location.origin}/forms/${f.publicId}`,
                    );
                    setMessage(
                      "Link copied. Draft forms are unavailable until published.",
                    );
                  } catch {
                    setMessage("Could not copy the link.");
                  }
                }}
              >
                Copy link
              </Button>
            </div>
          </section>
        ))}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </div>
      {canEdit && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              try {
                const r = await saveLeadFormAction(
                  draft,
                  selected
                    ? { id: selected.id, revision: selected.revision }
                    : undefined,
                );
                if (r.ok) {
                  choose(null);
                  setMessage("Form saved.");
                } else setMessage(r.error);
              } catch {
                setMessage("Could not save form.");
              }
            });
          }}
        >
          <div className="flex items-center justify-between">
            <h2 className="eyebrow-style">
              {selected ? "Edit form" : "New form"}
            </h2>
            {selected && (
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => choose(null)}
              >
                New form
              </Button>
            )}
          </div>
          {(["title", "source", "privacyUrl", "successMessage"] as const).map(
            (key) => (
              <Field
                key={key}
                label={
                  {
                    title: "Title",
                    source: "Lead source",
                    privacyUrl: "Privacy policy URL (HTTPS)",
                    successMessage: "Success message",
                  }[key]
                }
                htmlFor={`${prefix}-${key}`}
              >
                <Input
                  id={`${prefix}-${key}`}
                  type={key === "privacyUrl" ? "url" : "text"}
                  required
                  value={draft[key]}
                  disabled={pending}
                  maxLength={
                    {
                      title: 120,
                      source: 200,
                      privacyUrl: 1000,
                      successMessage: 500,
                    }[key]
                  }
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: e.target.value })
                  }
                />
              </Field>
            ),
          )}
          <Field label="Description" htmlFor={`${prefix}-description`}>
            <Textarea
              id={`${prefix}-description`}
              value={draft.description}
              maxLength={2000}
              disabled={pending}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
            />
          </Field>
          <FormChoice
            label="Assign new leads to"
            value={draft.ownerId === null ? "none" : String(draft.ownerId)}
            disabled={pending}
            onChange={(v) =>
              setDraft({ ...draft, ownerId: v === "none" ? null : Number(v) })
            }
            options={[
              { value: "none", label: "Unassigned" },
              ...members.map((m) => ({ value: String(m.id), label: m.name })),
            ]}
          />
          {(["showCompany", "showNotes"] as const).map((key) => (
            <FormChoice
              key={key}
              label={key === "showCompany" ? "Company field" : "Message field"}
              value={String(draft[key])}
              disabled={pending}
              onChange={(v) => setDraft({ ...draft, [key]: v === "true" })}
              options={[
                { value: "true", label: "Show" },
                { value: "false", label: "Hide" },
              ]}
            />
          ))}
          <p className="text-subtle text-xs">
            Name and email are always required. Submission does not enroll
            someone in marketing sequences.
          </p>
          <Button type="submit" variant="primary" disabled={pending}>
            Save form
          </Button>
        </form>
      )}
    </div>
  );
}
