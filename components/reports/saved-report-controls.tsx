"use client";

import { useId, useState, useTransition } from "react";
import FormChoice from "@/components/_common/form-choice";
import { moneyInput, parseMoney } from "@/lib/money";
import { useRouter } from "next/navigation";
import Field from "@/components/_ui/field";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import {
  archiveReportAction,
  previewReportAction,
  saveReportAction,
} from "@/app/actions/saved-reports";
import type {
  ReportOptions,
  SavedReport,
  SavedReportResult,
} from "@/lib/db/saved-reports";
import {
  DEFAULT_REPORT_FILTERS,
  type ReportFilters,
} from "@/lib/report-filters";
import SavedReportResults from "./saved-report-results";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";

export default function SavedReportControls({
  report,
  options,
}: {
  report?: SavedReport;
  options: ReportOptions;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="primary"
        size="sm"
        disabled={pending}
        onClick={() => setEditing(true)}
      >
        {report ? "Edit report" : "New report"}
      </Button>
      {report && (
        <Button
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() => {
            setError("");
            startTransition(async () => {
              try {
                const result = await archiveReportAction(
                  report.id,
                  report.revision,
                );
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                router.push("/reports/saved");
                router.refresh();
              } catch {
                setError(
                  "Could not confirm the archive. Reload to check the report.",
                );
              }
            });
          }}
        >
          {pending ? "Archiving…" : "Archive report"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
      {editing && (
        <Editor
          report={report}
          options={options}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function Editor({
  report,
  options,
  onClose,
}: {
  report?: SavedReport;
  options: ReportOptions;
  onClose: () => void;
}) {
  const router = useRouter();
  const prefix = useId();
  const [name, setName] = useState(report?.name ?? "");
  const [filters, setFilters] = useState<ReportFilters>(
    report?.filters ?? DEFAULT_REPORT_FILTERS,
  );
  const [minValue, setMinValue] = useState(
    report?.filters.minValueMinor == null
      ? ""
      : moneyInput(report.filters.minValueMinor),
  );
  const [maxValue, setMaxValue] = useState(
    report?.filters.maxValueMinor == null
      ? ""
      : moneyInput(report.filters.maxValueMinor),
  );
  const [preview, setPreview] = useState<SavedReportResult | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function change(patch: Partial<ReportFilters>) {
    setFilters((current) => ({ ...current, ...patch }));
    // An old preview must never look like the answer to newly selected filters.
    setPreview(null);
    setError("");
  }
  function run(save: boolean) {
    const minimum = minValue === "" ? null : parseMoney(minValue);
    const maximum = maxValue === "" ? null : parseMoney(maxValue);
    if (
      (minValue !== "" && minimum === null) ||
      (maxValue !== "" && maximum === null) ||
      (minimum !== null && maximum !== null && minimum > maximum)
    ) {
      setError("Check the value range; use up to two decimal places.");
      return;
    }
    const definition = {
      ...filters,
      minValueMinor: minimum,
      maxValueMinor: maximum,
    };
    setError("");
    startTransition(async () => {
      try {
        if (save) {
          const result = await saveReportAction(
            name,
            definition,
            report ? { id: report.id, revision: report.revision } : undefined,
          );
          if (!result.ok) {
            setError(result.error);
            return;
          }
          onClose();
          router.push(`/reports/saved/${result.id}`);
        } else {
          const result = await previewReportAction(definition);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setPreview(result.result);
        }
      } catch {
        setError(
          "The request was interrupted. Reload to check whether the report was saved before retrying.",
        );
      }
    });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-[900px] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {report ? "Edit saved report" : "New saved report"}
          </DialogTitle>
          <DialogDescription>
            Shared with this workspace. Save filters to run them against current
            deals whenever the report opens. Workspace members can edit or
            archive it.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run(true);
          }}
          className="flex flex-col"
        >
          <fieldset
            disabled={pending}
            className="grid gap-4 px-6 py-5 sm:grid-cols-2"
          >
            <Field
              required
              label="Report name"
              htmlFor={`${prefix}-report-name`}
              className="sm:col-span-2"
            >
              <Input
                id={`${prefix}-report-name`}
                required
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="mt-1"
              />
            </Field>
            {(
              [
                ["stageId", "Stage", options.stages],
                ["companyId", "Account", options.companies],
                ["teamId", "Owner’s team", options.teams],
              ] as const
            ).map(([key, label, items]) => (
              <FormChoice
                key={key}
                label={label}
                disabled={pending}
                value={String(filters[key] ?? "all")}
                onChange={(value) =>
                  change({ [key]: value === "all" ? null : Number(value) })
                }
                options={[
                  { value: "all", label: "All" },
                  ...items.map((i) => ({ value: String(i.id), label: i.name })),
                ]}
              />
            ))}
            <Field label="Minimum deal value" htmlFor={`${prefix}-minimum`}>
              <Input
                id={`${prefix}-minimum`}
                inputMode="decimal"
                value={minValue}
                onChange={(e) => {
                  setMinValue(e.target.value);
                  setPreview(null);
                }}
              />
            </Field>
            <Field label="Maximum deal value" htmlFor={`${prefix}-maximum`}>
              <Input
                id={`${prefix}-maximum`}
                inputMode="decimal"
                value={maxValue}
                onChange={(e) => {
                  setMaxValue(e.target.value);
                  setPreview(null);
                }}
              />
            </Field>
            <Field label="Pipeline" htmlFor={`${prefix}-pipeline`}>
              <Select
                value={String(filters.pipelineId ?? "all")}
                onValueChange={(value) =>
                  change({
                    pipelineId: value === "all" ? null : Number(value),
                  })
                }
                disabled={pending}
              >
                <SelectTrigger id={`${prefix}-pipeline`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All pipelines</SelectItem>
                  {filters.pipelineId !== null &&
                    !options.pipelines.some(
                      (p) => p.id === filters.pipelineId,
                    ) && (
                      <SelectItem value={String(filters.pipelineId)}>
                        Unavailable pipeline
                      </SelectItem>
                    )}
                  {options.pipelines.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Owner" htmlFor={`${prefix}-owner`}>
              <Select
                value={String(filters.owner)}
                onValueChange={(value) =>
                  change({
                    owner:
                      value === "all" || value === "unassigned"
                        ? value
                        : Number(value),
                  })
                }
                disabled={pending}
              >
                <SelectTrigger id={`${prefix}-owner`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All owners</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  {typeof filters.owner === "number" &&
                    !options.members.some((m) => m.id === filters.owner) && (
                      <SelectItem value={String(filters.owner)}>
                        Unavailable owner
                      </SelectItem>
                    )}
                  {options.members.map((m) => (
                    <SelectItem key={m.id} value={String(m.id)}>
                      {m.name} ({m.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Outcome" htmlFor={`${prefix}-outcome`}>
              <Select
                value={String(filters.outcome)}
                onValueChange={(value) =>
                  change({
                    outcome: value as ReportFilters["outcome"],
                  })
                }
                disabled={pending}
              >
                <SelectTrigger id={`${prefix}-outcome`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["all", "open", "won", "lost"] as const).map((value) => (
                    <SelectItem key={value} value={String(value)}>
                      {value === "all" ? "All outcomes" : value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Currency (blank for all)"
              htmlFor={`${prefix}-currency-blank-for-all-`}
            >
              <Input
                id={`${prefix}-currency-blank-for-all-`}
                placeholder="USD"
                maxLength={3}
                pattern="[A-Z]{3}"
                value={filters.currency ?? ""}
                onChange={(event) =>
                  change({ currency: event.target.value.toUpperCase() || null })
                }
              />
            </Field>
            <Field
              label="Expected close"
              htmlFor={`${prefix}-expected-close`}
              className="sm:col-span-2"
            >
              <Select
                value={String(filters.close)}
                onValueChange={(value) =>
                  change({
                    close: value as ReportFilters["close"],
                    from: null,
                    to: null,
                  })
                }
                disabled={pending}
              >
                <SelectTrigger id={`${prefix}-expected-close`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">
                    Any date, including not set
                  </SelectItem>
                  <SelectItem value="range">Date range (inclusive)</SelectItem>
                  <SelectItem value="missing">No date set</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {filters.close === "range" && (
              <>
                <Field label="From" htmlFor={`${prefix}-from`}>
                  <Input
                    id={`${prefix}-from`}
                    type="date"
                    value={filters.from ?? ""}
                    onChange={(event) =>
                      change({ from: event.target.value || null })
                    }
                  />
                </Field>
                <Field label="Through" htmlFor={`${prefix}-through`}>
                  <Input
                    id={`${prefix}-through`}
                    type="date"
                    value={filters.to ?? ""}
                    onChange={(event) =>
                      change({ to: event.target.value || null })
                    }
                  />
                </Field>
                <p className="text-subtle text-[12px] sm:col-span-2">
                  Set at least one boundary. Deals without a close date are
                  excluded from date ranges.
                </p>
              </>
            )}
          </fieldset>
          {preview && (
            <div className="px-6 pb-5">
              <SavedReportResults result={preview} />
            </div>
          )}
          <DialogFooter>
            {error && (
              <p role="alert" className="text-danger mr-auto text-[13px]">
                {error}
              </p>
            )}
            <Button
              type="button"
              variant="subtle"
              size="sm"
              disabled={pending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={pending}
              onClick={() => run(false)}
            >
              Preview results
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={pending}
            >
              {pending ? "Working…" : "Save report"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
