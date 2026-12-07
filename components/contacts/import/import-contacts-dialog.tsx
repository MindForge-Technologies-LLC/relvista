"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import { ScrollArea } from "@/components/_ui/scroll-area";
import {
  contactImportPlan,
  readContactImport,
  type DuplicateMode,
  type ContactField,
  type ContactImportReading,
  type ContactImportRow,
} from "@/lib/import-contacts";
import {
  contactImportContextAction,
  importContactsAction,
} from "@/app/actions/contacts";
import ImportIcon from "@/public/assets/images/companies/toolbar/import.svg";

/**
 * Loading a CSV of people.
 *
 * The sibling of the companies import, and deliberately the same shape —
 * choose a file, see exactly what it would do, then do it. The one thing
 * this preview has to show that the other does not is the company column:
 * a name that matches nothing is not an error, it is a contact who arrives
 * without an account, and somebody should know that before importing four
 * hundred of them.
 */
const COLUMN_LABELS: Record<ContactField, string> = {
  name: "Name",
  email: "Email",
  title: "Title",
  phone: "Phone",
  company: "Company",
  isPrimary: "Primary contact",
};

type Stage =
  | { step: "choose" }
  | { step: "reading" }
  | { step: "preview"; text: string; reading: ContactImportReading }
  | { step: "done"; imported: number; linked: number; skipped: number };

function companyNote(row: ContactImportRow) {
  switch (row.company.state) {
    case "matched":
      return row.company.name;
    case "ambiguous":
      return `${row.company.label} — more than one account, left unlinked`;
    case "unknown":
      return `${row.company.label} — no such account, left unlinked`;
    default:
      return "No company";
  }
}

export default function ImportContactsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [stage, setStage] = useState<Stage>({ step: "choose" });
  const [mode, setMode] = useState<DuplicateMode>("skip");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setStage({ step: "choose" });
    setMode("skip");
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }, []);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStage({ step: "reading" });

    const text = await file.text();

    // The accounts and the taken addresses come from the server even for
    // the preview: matching a company and counting duplicates are the two
    // things somebody decides on, and a stale list decides them wrongly.
    const context = await contactImportContextAction();
    if (!context.ok) {
      setError(context.error);
      setStage({ step: "choose" });
      return;
    }

    setStage({
      step: "preview",
      text,
      reading: readContactImport(text, {
        companies: context.companies,
        existingEmails: context.emails,
      }),
    });
  }

  function run() {
    if (stage.step !== "preview") return;
    const { text } = stage;

    setError(null);
    startTransition(async () => {
      const result = await importContactsAction(text, mode);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setStage({
        step: "done",
        imported: result.imported + result.updated,
        linked: result.linked,
        skipped: result.skippedDuplicates + result.skippedProblems,
      });
    });
  }

  const reading = stage.step === "preview" ? stage.reading : null;
  const plan = reading
    ? contactImportPlan(reading.rows, mode)
    : { create: [], update: [] };
  const willImport = [...plan.create, ...plan.update];
  const duplicates = reading
    ? reading.rows.filter((row) => row.duplicate && row.problems.length === 0)
    : [];
  const broken = reading
    ? reading.rows.filter((row) => row.problems.length > 0)
    : [];
  const unlinked = willImport.filter(
    (row) => row.company.state !== "matched",
  ).length;
  const found = reading
    ? (Object.keys(reading.columns) as ContactField[]).map(
        (key) => COLUMN_LABELS[key],
      )
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[640px]" onCloseAutoFocus={reset}>
        <DialogHeader>
          <DialogTitle>Import contacts</DialogTitle>
          <DialogDescription>
            A CSV with a row per person. The first row has to name the columns.
            A company column is matched to an account you already have; no
            accounts are created from it.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(event) => void choose(event.target.files?.[0])}
        />

        {stage.step === "choose" && (
          <div className="border-border flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center">
            <p className="text-subtle text-[13px]">
              Choose a .csv file to see what it would add.
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileRef.current?.click()}
            >
              Choose file
            </Button>
          </div>
        )}

        {stage.step === "reading" && (
          <p className="text-subtle px-1 py-12 text-center text-[13px]">
            Reading the file…
          </p>
        )}

        {reading && reading.fatal && (
          <p role="alert" className="text-danger px-1 py-8 text-[13px]">
            {reading.fatal}
          </p>
        )}

        {reading && !reading.fatal && (
          <div className="flex min-h-0 flex-col gap-4">
            <p className="text-subtle text-[12px]">
              Read {found.length} column{found.length === 1 ? "" : "s"}:{" "}
              <span className="text-foreground">{found.join(", ")}</span>
              {reading.header.length > found.length && (
                <> · {reading.header.length - found.length} ignored</>
              )}
            </p>

            <div className="border-border grid grid-cols-2 gap-px overflow-hidden rounded-lg border sm:grid-cols-4">
              {[
                { value: willImport.length, label: "to import" },
                { value: unlinked, label: "without an account" },
                { value: duplicates.length, label: "already here" },
                { value: broken.length, label: "cannot be read" },
              ].map((cell) => (
                <div key={cell.label} className="bg-card p-3">
                  <div className="text-foreground text-[18px] tabular-nums">
                    {cell.value}
                  </div>
                  <div className="text-subtle text-[12px]">{cell.label}</div>
                </div>
              ))}
            </div>

            {duplicates.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-[13px]">
                  {duplicates.length} email address
                  {duplicates.length === 1 ? " is" : "es are"} already in this
                  workspace:
                </span>
                <Select
                  value={mode}
                  onValueChange={(v) => setMode(v as DuplicateMode)}
                >
                  <SelectTrigger aria-label="What to do with duplicates">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="skip">Skip them</SelectItem>
                    <SelectItem value="update">
                      Update the existing contacts ({plan.update.length})
                    </SelectItem>
                    <SelectItem value="create">
                      Import them again as new contacts
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <ScrollArea className="max-h-[260px]">
              <div className="flex flex-col gap-px">
                {willImport.slice(0, 50).map((row) => (
                  <div
                    key={row.line}
                    className="bg-card flex items-baseline gap-3 rounded px-3 py-2 text-[13px]"
                  >
                    <span className="text-foreground min-w-0 flex-1 truncate">
                      {row.name}
                    </span>
                    <span className="text-subtle shrink-0 text-[12px]">
                      {companyNote(row)}
                    </span>
                  </div>
                ))}

                {willImport.length > 50 && (
                  <p className="text-subtle px-3 py-2 text-[12px]">
                    and {willImport.length - 50} more
                  </p>
                )}

                {broken.map((row) => (
                  <div
                    key={row.line}
                    className="bg-card flex items-baseline gap-3 rounded px-3 py-2 text-[13px]"
                  >
                    <span className="text-subtle shrink-0 tabular-nums">
                      Row {row.line}
                    </span>
                    <span className="text-danger min-w-0 flex-1">
                      {row.problems.join(" ")}
                    </span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        )}

        {stage.step === "done" && (
          <div className="px-1 py-8 text-center">
            <p className="text-foreground text-[15px]">
              Imported {stage.imported} contact{stage.imported === 1 ? "" : "s"}
              {stage.linked > 0 && <>, {stage.linked} attached to an account</>}
              .
            </p>
            {stage.skipped > 0 && (
              <p className="text-subtle mt-2 text-[13px]">
                {stage.skipped} row{stage.skipped === 1 ? " was" : "s were"}{" "}
                skipped.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {error && (
            <p role="alert" className="text-danger mr-auto text-[12px]">
              {error}
            </p>
          )}

          {stage.step === "done" ? (
            <DialogClose asChild>
              <Button variant="primary" size="sm">
                Done
              </Button>
            </DialogClose>
          ) : (
            <>
              <DialogClose asChild>
                <Button variant="subtle" size="sm" disabled={pending}>
                  Cancel
                </Button>
              </DialogClose>

              {reading && !reading.fatal && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() => fileRef.current?.click()}
                  >
                    Choose another
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={pending || willImport.length === 0}
                    onClick={run}
                  >
                    <ImportIcon aria-hidden className="size-3" />
                    {pending
                      ? "Importing…"
                      : `Import ${willImport.length} contact${willImport.length === 1 ? "" : "s"}`}
                  </Button>
                </>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
