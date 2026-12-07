"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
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
  importable,
  readImport,
  type ImportField,
  type ImportReading,
  type ImportRow,
} from "@/lib/import";
import {
  importCompaniesAction,
  importContextAction,
} from "@/app/actions/companies";
import ImportIcon from "@/public/assets/images/companies/toolbar/import.svg";

/**
 * Loading a CSV of accounts.
 *
 * Export has been in this toolbar since the prototype and import never
 * existed, which is the asymmetry that keeps people on the spreadsheet they
 * arrived with. The file they try first is usually one this product wrote,
 * so the export's own headings are the first alias of every column.
 *
 * ## The preview is a courtesy, not a gate
 *
 * Everything shown here is computed in the browser by `readImport`, and the
 * action ignores all of it: what travels is the raw text, and the server
 * re-reads it with the workspace's real members and real account names. Two
 * runs of one function, so the counts agree — but the one that decides is
 * the one that cannot be edited from a console.
 *
 * ## Why it shows what will happen before it happens
 *
 * An import is the least reversible thing in the product. Two hundred
 * accounts arriving at once cannot be undone with ctrl-Z, and the common
 * mistake — loading the same file twice — looks identical to a successful
 * import until somebody scrolls. So the duplicate count is on screen, with
 * the choice attached to it, before the button is live.
 */

const COLUMN_LABELS: Record<ImportField, string> = {
  name: "Company",
  segment: "Segment",
  owner: "Account owner",
  openDeals: "Open deals",
  pipelineValue: "Pipeline value",
  winProbability: "Win probability",
  interactionDate: "Last interaction date",
  interactionLabel: "Last interaction",
};

type Stage =
  | { step: "choose" }
  | { step: "reading" }
  | { step: "preview"; text: string; reading: ImportReading }
  | { step: "done"; imported: number; deals: number; skipped: number };

function ownerNote(row: ImportRow) {
  switch (row.owner.state) {
    case "matched":
      return row.owner.name;
    case "ambiguous":
      return `${row.owner.label} — more than one match, left unassigned`;
    case "unknown":
      return `${row.owner.label} — not in this workspace, left unassigned`;
    default:
      return "Unassigned";
  }
}

export default function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [stage, setStage] = useState<Stage>({ step: "choose" });
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = useCallback(() => {
    setStage({ step: "choose" });
    setSkipDuplicates(true);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }, []);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStage({ step: "reading" });

    const text = await file.text();

    /*
     * The members and the taken names come from the server even for the
     * preview. Owner matching and the duplicate count are the two things a
     * person decides on, and deciding on a stale list is worse than
     * deciding on none.
     */
    const context = await importContextAction();
    if (!context.ok) {
      setError(context.error);
      setStage({ step: "choose" });
      return;
    }

    setStage({
      step: "preview",
      text,
      reading: readImport(text, {
        members: context.members,
        existingNames: context.names,
      }),
    });
  }

  function run() {
    if (stage.step !== "preview") return;
    const { text } = stage;

    setError(null);
    startTransition(async () => {
      const result = await importCompaniesAction(text, skipDuplicates);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setStage({
        step: "done",
        imported: result.imported,
        deals: result.deals,
        skipped: result.skippedDuplicates + result.skippedProblems,
      });
    });
  }

  const reading = stage.step === "preview" ? stage.reading : null;
  const willImport = reading ? importable(reading.rows, skipDuplicates) : [];
  const duplicates = reading
    ? reading.rows.filter((row) => row.duplicate && row.problems.length === 0)
    : [];
  const broken = reading ? reading.rows.filter((row) => row.problems.length > 0) : [];
  const found = reading
    ? (Object.keys(reading.columns) as ImportField[]).map((key) => COLUMN_LABELS[key])
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[640px]" onCloseAutoFocus={reset}>
        <DialogHeader>
          <DialogTitle>Import companies</DialogTitle>
          <DialogDescription>
            A CSV with a row per account. The first row has to name the
            columns; a file exported from here will import as it is.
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

            <div className="border-border grid grid-cols-3 gap-px overflow-hidden rounded-lg border">
              {[
                { value: willImport.length, label: "to import" },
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
              <label className="flex cursor-pointer items-center gap-3">
                <Checkbox
                  checked={skipDuplicates}
                  onCheckedChange={(next) => setSkipDuplicates(next === true)}
                />
                <span className="text-[13px]">
                  Skip the {duplicates.length} account
                  {duplicates.length === 1 ? "" : "s"} already in this workspace
                </span>
              </label>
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
                      {row.segment ?? "No segment"} · {ownerNote(row)}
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
              Imported {stage.imported} compan
              {stage.imported === 1 ? "y" : "ies"}
              {stage.deals > 0 && <> and {stage.deals} deals</>}.
            </p>
            {stage.skipped > 0 && (
              <p className="text-subtle mt-2 text-[13px]">
                {stage.skipped} row{stage.skipped === 1 ? " was" : "s were"} skipped.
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
                      : `Import ${willImport.length} compan${willImport.length === 1 ? "y" : "ies"}`}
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
