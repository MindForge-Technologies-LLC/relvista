"use client";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import type { LeadForm } from "@/lib/lead-forms";
type WidgetApi = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      size: "compact";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: WidgetApi;
  }
}
export default function PublicLeadForm({
  form,
  token,
  siteKey,
}: {
  form: Pick<
    LeadForm,
    | "title"
    | "description"
    | "showCompany"
    | "showNotes"
    | "privacyUrl"
    | "successMessage"
  >;
  token: string;
  siteKey: string;
}) {
  const container = useRef<HTMLDivElement>(null),
    widget = useRef<string | null>(null),
    requestKey = useRef<string | null>(null);
  const [challenge, setChallenge] = useState(""),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState(""),
    [done, setDone] = useState(false);
  useEffect(
    () => () => {
      if (widget.current !== null) {
        window.turnstile?.remove(widget.current);
        widget.current = null;
      }
    },
    [],
  );
  function renderWidget() {
    if (!container.current || widget.current !== null || !window.turnstile)
      return;
    widget.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      action: "lead_intake",
      // Normal/flexible widgets have a 300px minimum, wider than the form
      // interior at 320px. Compact also survives viewport resizing.
      size: "compact",
      callback: setChallenge,
      "expired-callback": () => setChallenge(""),
      "error-callback": () => {
        setChallenge("");
        setMessage("Verification could not load. Please reload and try again.");
      },
    });
  }
  return (
    <div className="border-border bg-card mx-auto w-full max-w-lg space-y-6 rounded-xl border p-6 sm:p-8">
      <h1 className="text-2xl font-semibold">{form.title}</h1>
      {done ? (
        <p role="status">{form.successMessage}</p>
      ) : (
        <>
          <p className="text-subtle text-sm whitespace-pre-wrap">
            {form.description}
          </p>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
            onReady={renderWidget}
          />
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (pending || !challenge) return;
              const data = new FormData(e.currentTarget);
              requestKey.current ??= crypto.randomUUID();
              setPending(true);
              setMessage("");
              try {
                const response = await fetch(`/api/forms/${token}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    name: data.get("name"),
                    email: data.get("email"),
                    companyName: data.get("companyName") ?? "",
                    notes: data.get("notes") ?? "",
                    challenge,
                    requestKey: requestKey.current,
                  }),
                });
                const result = await response.json();
                if (response.ok && result.ok) setDone(true);
                else
                  setMessage(
                    result.error ?? "Could not submit. Please try again.",
                  );
              } catch {
                setMessage(
                  "Could not confirm delivery. Retry to check this same submission.",
                );
              } finally {
                setPending(false);
                setChallenge("");
                if (widget.current !== null)
                  window.turnstile?.reset(widget.current);
              }
            }}
          >
            <Field label="Name" htmlFor="lead-name">
              <Input
                id="lead-name"
                name="name"
                required
                maxLength={200}
                autoComplete="name"
                disabled={pending}
              />
            </Field>
            <Field label="Email" htmlFor="lead-email">
              <Input
                id="lead-email"
                name="email"
                required
                type="email"
                maxLength={320}
                autoComplete="email"
                disabled={pending}
              />
            </Field>
            {form.showCompany && (
              <Field label="Company" htmlFor="lead-company">
                <Input
                  id="lead-company"
                  name="companyName"
                  maxLength={200}
                  autoComplete="organization"
                  disabled={pending}
                />
              </Field>
            )}
            {form.showNotes && (
              <Field label="How can we help?" htmlFor="lead-notes">
                <Textarea
                  id="lead-notes"
                  name="notes"
                  maxLength={10000}
                  disabled={pending}
                />
              </Field>
            )}
            <p className="text-subtle text-xs">
              Your information will be used to respond to this enquiry.{" "}
              <a
                href={form.privacyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Privacy policy
              </a>
            </p>
            <div ref={container} />
            {message && (
              <p role="alert" className="text-danger text-sm">
                {message}
              </p>
            )}
            <Button
              type="submit"
              variant="primary"
              disabled={pending || !challenge}
            >
              {pending ? "Submitting…" : "Send enquiry"}
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
