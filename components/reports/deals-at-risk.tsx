import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
import { Empty, Figures, ReportHeader, money } from "./report-shell";
import {
  QUIET_DAYS,
  type AtRiskReason,
  type AtRiskReport,
} from "@/lib/db/reports";

/**
 * Open deals that need somebody to look at them.
 *
 * The reasons are shown per row rather than reduced to a single severity,
 * because a deal that is both overdue and quiet is a different conversation
 * from one that is merely undated, and the list is sorted by value so the
 * expensive version of each problem is at the top.
 */
const LABELS: Record<AtRiskReason, string> = {
  overdue: "Overdue",
  "no-close-date": "No close date",
  quiet: "Quiet",
};

const TONES: Record<AtRiskReason, string> = {
  overdue:
    "bg-[var(--tag-red-bg)] border-[var(--tag-red-border)] text-[var(--tag-red-text)]",
  "no-close-date":
    "bg-[var(--tag-amber-bg)] border-[var(--tag-amber-border)] text-[var(--tag-amber-text)]",
  quiet: "bg-muted border-border text-chip",
};

export default function DealsAtRisk({ report }: { report: AtRiskReport }) {
  return (
    <div className="flex flex-col gap-6">
      <ReportHeader
        title="Deals at risk"
        description={`Open deals that are past their expected close, have no expected close at all, or sit on an account nobody has touched in ${QUIET_DAYS} days. A deal can be more than one of those, and those are the ones to read first.`}
      />

      <Figures
        figures={[
          { value: String(report.deals.length), label: "deals" },
          { value: money(report.valueMinor), label: "open value" },
          { value: String(report.counts.overdue), label: "overdue" },
          { value: String(report.counts.quiet), label: "quiet" },
        ]}
      />

      {report.deals.length === 0 ? (
        <Empty>
          Nothing is at risk. Every open deal has a close date in the future and
          an account somebody has been in touch with.
        </Empty>
      ) : (
        <div className="border-border overflow-x-auto rounded-lg border">
          <Table className="min-w-[720px]">
            <TableHeader>
              <TableRow className="border-border text-subtle border-b text-left">
                <TableHead className="p-3 font-normal">Deal</TableHead>
                <TableHead className="p-3 font-normal">Owner</TableHead>
                <TableHead className="p-3 text-right font-normal">
                  Value
                </TableHead>
                <TableHead className="p-3 font-normal">
                  Expected close
                </TableHead>
                <TableHead className="p-3 font-normal">Why</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.deals.map((deal) => (
                <TableRow
                  key={deal.id}
                  className="border-border border-b last:border-b-0"
                >
                  <TableCell className="p-3">
                    <span className="text-foreground block font-medium">
                      {deal.name}
                    </span>
                    <span className="text-subtle block">
                      {deal.companyName} · {deal.stageName}
                    </span>
                  </TableCell>
                  <TableCell className="text-subtle p-3">
                    {deal.ownerName ?? "Unassigned"}
                  </TableCell>
                  <TableCell className="text-foreground p-3 text-right tabular-nums">
                    {money(deal.valueMinor)}
                  </TableCell>
                  <TableCell className="text-subtle p-3 tabular-nums">
                    {deal.expectedClose ?? "—"}
                    {deal.daysOverdue !== null && deal.daysOverdue > 0 && (
                      <span className="text-danger">
                        {" "}
                        · {deal.daysOverdue}d late
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="p-3">
                    <span className="flex flex-wrap gap-1">
                      {deal.reasons.map((reason) => (
                        <span
                          key={reason}
                          className={`rounded-md border px-2 py-0.5 text-[12px] ${TONES[reason]}`}
                        >
                          {LABELS[reason]}
                          {reason === "quiet" &&
                            ` · ${deal.daysQuiet === null ? "never" : `${deal.daysQuiet}d`}`}
                        </span>
                      ))}
                    </span>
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
