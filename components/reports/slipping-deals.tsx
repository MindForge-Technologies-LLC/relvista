import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
import Link from "next/link";
import { Empty, Figures, ReportHeader } from "./report-shell";
import { SLIPPAGE_DAYS, type SlippageReport } from "@/lib/db/slippage";

export default function SlippingDeals({ report }: { report: SlippageReport }) {
  return (
    <div className="flex flex-col gap-6">
      <ReportHeader
        title="Slipping deals"
        description={`Open deals whose expected close was pushed to a later date in the last ${SLIPPAGE_DAYS} days. Days pushed adds each postponement; it is not days overdue. Moving a date earlier does not erase a previous postponement.`}
      />
      <Figures
        figures={[
          { value: String(report.matched), label: "deals postponed" },
          { value: String(report.postponements), label: "postponements" },
          { value: String(report.daysPushed), label: "total days pushed" },
          { value: String(report.deals.length), label: "deals shown" },
        ]}
      />
      <p className="text-subtle text-[12px]">
        History starts when change tracking is enabled. Earlier changes cannot
        be reconstructed. Setting or removing a date is recorded in deal history
        but is not counted as a postponement.
      </p>
      {!report.matched ? (
        <Empty>No recorded postponements for open deals in this period.</Empty>
      ) : (
        <div className="border-border overflow-x-auto rounded-lg border">
          <Table className="min-w-[850px]">
            <caption className="text-subtle p-3 text-left">
              Showing {report.deals.length} of {report.matched} matches. Totals
              include every match.
            </caption>
            <TableHeader>
              <TableRow className="border-border text-subtle border-b text-left">
                {[
                  "Deal",
                  "Owner",
                  "Value",
                  "Last postponement",
                  "Current close",
                  "Times / days pushed",
                ].map((label) => (
                  <TableHead key={label} className="p-3 font-normal">
                    {label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.deals.map((deal) => (
                <TableRow
                  key={deal.id}
                  className="border-border border-b last:border-b-0"
                >
                  <TableCell className="p-3">
                    <Link
                      className="font-medium underline underline-offset-4"
                      href={`/pipelines/${deal.pipelineId}?deal=${deal.id}`}
                    >
                      {deal.name}
                    </Link>
                    <span className="text-subtle block">
                      {deal.company} · {deal.stage}
                    </span>
                  </TableCell>
                  <TableCell className="p-3">
                    {deal.owner ?? "Unassigned"}
                  </TableCell>
                  <TableCell className="p-3 tabular-nums">
                    {new Intl.NumberFormat("en-US", {
                      style: "currency",
                      currency: deal.currency,
                    }).format(Number(deal.valueMinor) / 100)}
                  </TableCell>
                  <TableCell className="p-3 tabular-nums">
                    {deal.previousClose} → {deal.postponedTo}
                    <span className="text-subtle block">
                      {deal.lastPostponedAt.slice(0, 10)}
                    </span>
                  </TableCell>
                  <TableCell className="p-3 tabular-nums">
                    {deal.expectedClose ?? "Not set"}
                  </TableCell>
                  <TableCell className="p-3 tabular-nums">
                    {deal.postponements} / {deal.daysPushed}d
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
