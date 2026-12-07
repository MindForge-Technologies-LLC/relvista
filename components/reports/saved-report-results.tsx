import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
import Link from "next/link";
import type { SavedReportResult } from "@/lib/db/saved-reports";
import { Empty } from "./report-shell";

/** Keep aggregate cents exact even when their sum exceeds Number.MAX_SAFE_INTEGER. */
function money(minor: string, currency: string) {
  const digits = minor.padStart(3, "0");
  return `${currency} ${BigInt(digits.slice(0, -2)).toLocaleString("en-US")}.${digits.slice(-2)}`;
}

export default function SavedReportResults({
  result,
}: {
  result: SavedReportResult;
}) {
  if (!result.available)
    return (
      <Empty>
        A selected pipeline or owner is no longer available. Edit the report to
        choose a replacement; its filters have not been broadened.
      </Empty>
    );
  if (!result.matched) return <Empty>No deals match these filters.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {result.totals.map((total) => (
          <div
            key={total.currency}
            className="border-border bg-card rounded-lg border p-4"
          >
            <p className="text-[18px] tabular-nums">
              {money(total.valueMinor, total.currency)}
            </p>
            <p className="text-subtle mt-1 text-[13px]">
              {total.count} deals · {total.open} open · {total.won} won ·{" "}
              {total.lost} lost
            </p>
          </div>
        ))}
      </div>
      <div className="border-border overflow-x-auto rounded-lg border">
        <Table className="min-w-[700px] text-left">
          <caption className="text-subtle p-3 text-left">
            Showing {result.deals.length} of {result.matched} matches, highest
            value first. Totals include all matches, separately per currency.
          </caption>
          <TableHeader>
            <TableRow className="border-border border-b">
              {[
                "Deal / account",
                "Owner",
                "Stage / outcome",
                "Value",
                "Expected close",
              ].map((label) => (
                <TableHead key={label} className="p-3 font-normal">
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.deals.map((deal) => (
              <TableRow
                key={deal.id}
                className="border-border border-b last:border-0"
              >
                <TableCell className="p-3">
                  <Link
                    className="underline underline-offset-4"
                    href={`/pipelines/${deal.pipelineId}?deal=${deal.id}`}
                  >
                    {deal.name}
                  </Link>
                  <span className="text-subtle block">{deal.company}</span>
                </TableCell>
                <TableCell className="p-3">
                  {deal.owner ?? "Unassigned"}
                </TableCell>
                <TableCell className="p-3">
                  {deal.stage}
                  <span className="text-subtle block">{deal.outcome}</span>
                </TableCell>
                <TableCell className="p-3 tabular-nums">
                  {money(deal.valueMinor, deal.currency)}
                </TableCell>
                <TableCell className="p-3">
                  {deal.expectedClose ?? "Not set"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
