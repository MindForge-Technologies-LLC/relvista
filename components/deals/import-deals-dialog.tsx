"use client";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";

import { useRef, useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import { Checkbox } from "@/components/_ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import {
  importDealsAction,
  previewDealsImportAction,
} from "@/app/actions/import-deals";
import { downloadCsv } from "@/lib/csv";
import {
  importableDeals,
  MAX_DEAL_IMPORT_BYTES,
  type DealImportReading,
} from "@/lib/import-deals";

export default function ImportDealsDialog({
  pipelineId,
  pipelineName,
  onClose,
}: {
  pipelineId: number;
  pipelineName: string;
  onClose: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [reading, setReading] = useState<DealImportReading | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    imported: number;
    skipped: number;
  } | null>(null);
  const [pending, startTransition] = useTransition();
  const count = reading ? importableDeals(reading, skipDuplicates).length : 0;

  function choose(file: File | undefined) {
    if (!file) return;
    setReading(null);
    setError(null);
    if (file.size > MAX_DEAL_IMPORT_BYTES) {
      setError("That file is over 2MB. Split it and import in parts.");
      return;
    }
    startTransition(async () => {
      try {
        const csv = await file.text();
        const result = await previewDealsImportAction(csv, pipelineId);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setText(csv);
        setReading(result.reading);
      } catch {
        setError("Could not read or preview this file. Please try again.");
      }
    });
  }

  function run() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await importDealsAction(
          text,
          pipelineId,
          skipDuplicates,
        );
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setDone({
          imported: result.imported,
          skipped: result.skippedProblems + result.skippedDuplicates,
        });
      } catch {
        // A lost response can happen after commit. Do not claim rollback:
        // previewing again with duplicate skipping makes a retry reviewable.
        setError(
          "The response was interrupted. Check the board or preview again before retrying.",
        );
        setReading(null);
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
      <DialogContent className="max-w-[760px]">
        <DialogHeader>
          <DialogTitle>Import deals</DialogTitle>
          <DialogDescription>
            Up to 500 rows, 2MB. Required columns: Name, Company, Stage, Value
            (USD). Pipeline defaults to {pipelineName}. Accounts, pipelines,
            stages and owners must already exist. Optional: Owner (email or
            name), Probability, Expected close, Closed date, Currency (USD).
            Dates use YYYY-MM-DD. Won/lost deals need their actual Closed date.
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 py-5">
        {done ? (
          <p role="status" className="py-8 text-center text-[14px]">
            Imported {done.imported} deal{done.imported === 1 ? "" : "s"}.{" "}
            {done.skipped} rows skipped.
          </p>
        ) : (
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Deal CSV file"
              disabled={pending}
              onChange={(event) => {
                choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => fileRef.current?.click()}
              >
                {reading ? "Choose another file" : "Choose CSV file"}
              </Button>
              <Button
                variant="subtle"
                size="sm"
                disabled={pending}
                onClick={() =>
                  downloadCsv("deals-template.csv", [
                    [
                      "Name",
                      "Company",
                      "Pipeline",
                      "Stage",
                      "Value",
                      "Currency",
                      "Owner",
                      "Probability",
                      "Expected close",
                      "Closed date",
                    ],
                    [
                      "Example opportunity",
                      "Your existing account",
                      pipelineName,
                      "Your existing stage",
                      "1250.50",
                      "USD",
                      "",
                      "",
                      "",
                      "",
                    ],
                  ])
                }
              >
                Download template
              </Button>
            </div>
            {pending && (
              <p role="status" className="text-subtle text-[13px]">
                Working…
              </p>
            )}
            {reading?.fatal && (
              <p role="alert" className="text-danger text-[13px]">
                {reading.fatal}
              </p>
            )}
            {reading && !reading.fatal && (
              <>
                <p aria-live="polite" className="text-[13px]">
                  {count} to import ·{" "}
                  {reading.rows.filter((row) => row.problems.length).length}{" "}
                  invalid ·{" "}
                  {
                    reading.rows.filter(
                      (row) => row.duplicate && !row.problems.length,
                    ).length
                  }{" "}
                  duplicates
                </p>
                <label className="flex items-center gap-2 text-[13px]">
                  <Checkbox
                    checked={skipDuplicates}
                    disabled={pending}
                    onCheckedChange={(checked) =>
                      setSkipDuplicates(checked === true)
                    }
                  />
                  Skip matching deal names on the same account and pipeline
                </label>
                <p className="text-subtle text-[12px]">
                  Invalid rows are skipped. Matches are checked again when you
                  import.
                </p>
                <div className="border-border max-h-[300px] overflow-auto rounded border">
                  <Table className="text-left text-[12px]">
                    <TableHeader>
                      <TableRow className="border-border border-b">
                        {[
                          "Row / deal",
                          "Account / pipeline / stage",
                          "USD",
                          "Result",
                        ].map((label) => (
                          <TableHead key={label} className="p-2 font-normal">
                            {label}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {reading.rows.map((row) => (
                        <TableRow
                          key={row.line}
                          className="border-border border-b align-top"
                        >
                          <TableCell className="p-2">
                            {row.line}. {row.name}
                          </TableCell>
                          <TableCell className="p-2">
                            {row.company}
                            <br />
                            {row.pipeline} / {row.stage}
                          </TableCell>
                          <TableCell className="p-2 tabular-nums">
                            {(row.valueMinor / 100).toFixed(2)}
                          </TableCell>
                          <TableCell
                            className={`p-2 ${row.problems.length ? "text-danger" : "text-subtle"}`}
                          >
                            {row.problems.length
                              ? row.problems.join(" ")
                              : row.duplicate && skipDuplicates
                                ? "Skip duplicate"
                                : "Import"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-danger text-[13px]">
            {error}
          </p>
        )}
        </div>
        <DialogFooter>
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={onClose}
          >
            {done ? "Done" : "Cancel"}
          </Button>
          {!done && reading && !reading.fatal && (
            <Button
              variant="primary"
              size="sm"
              disabled={pending || count === 0}
              onClick={run}
            >
              Import {count} deals
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
