"use client";
import { useState, useTransition } from "react";
import { saveDeliveryPreferences } from "@/app/actions/delivery";
import Button from "@/components/_ui/button";
import FormChoice from "@/components/_common/form-choice";
export default function DeliveryPreferences({
  email,
  digest,
}: {
  email: boolean;
  digest: boolean;
}) {
  const [enabled, setEnabled] = useState(email),
    [weekly, setWeekly] = useState(digest),
    [message, setMessage] = useState(""),
    [pending, start] = useTransition();
  return (
    <form
      className="max-w-lg space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await saveDeliveryPreferences(enabled, weekly);
            setMessage(
              r.ok ? "Preferences saved." : (r.error ?? "Could not save."),
            );
          } catch {
            setMessage("Could not save.");
          }
        });
      }}
    >
      <FormChoice
        label="Email reminders"
        disabled={pending}
        value={String(enabled)}
        onChange={(v) => setEnabled(v === "true")}
        options={[
          { value: "true", label: "Enabled" },
          { value: "false", label: "Disabled" },
        ]}
      />
      <FormChoice
        label="Weekly review digest"
        disabled={pending}
        value={String(weekly)}
        onChange={(v) => setWeekly(v === "true")}
        options={[
          { value: "true", label: "Send weekly" },
          { value: "false", label: "Off" },
        ]}
      />
      <Button type="submit" disabled={pending} variant="primary" size="sm">
        Save preferences
      </Button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </form>
  );
}
