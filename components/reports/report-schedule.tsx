"use client";
import { useState, useTransition } from "react";
import FormChoice from "@/components/_common/form-choice";
import { scheduleReportAction } from "@/app/actions/report-schedules";
export default function ReportSchedule({
  reportId,
  cadence,
}: {
  reportId: number;
  cadence: string;
}) {
  const [message, setMessage] = useState(""),
    [pending, start] = useTransition();
  return (
    <div className="max-w-xs space-y-2">
      <FormChoice
        label="Email me this report"
        value={cadence}
        disabled={pending}
        options={[
          { value: "off", label: "Off" },
          { value: "daily", label: "Daily" },
          { value: "weekly", label: "Weekly" },
        ]}
        onChange={(value) =>
          start(async () => {
            try {
              const r = await scheduleReportAction(
                reportId,
                value as "daily" | "weekly" | "off",
              );
              setMessage(
                r.ok
                  ? "Schedule saved. Email preferences still apply."
                  : (r.error ?? "Could not save."),
              );
            } catch {
              setMessage("Could not save schedule.");
            }
          })
        }
      />
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
