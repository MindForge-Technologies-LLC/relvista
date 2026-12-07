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
  WIN_LOSS_MONTHS,
  type WinLossReport,
  type WinLossRow,
} from "@/lib/db/reports";

/**
 * What was decided, and how it went.
 *
 * Only closed deals appear. An open deal has not been won or lost, and
 * counting it either way is how a win rate reports a quarter that has not
 * happened yet.
 */
function BreakdownTable({
  caption,
  heading,
  rows,
}: {
  caption: string;
  heading: string;
  rows: WinLossRow[];
}) {
  return (
    <div>
      <h3 className="text-[14px] font-medium">{caption}</h3>
      <div className="border-border mt-3 overflow-x-auto rounded-lg border">
        <Table className="min-w-[560px]">
          <TableHeader>
            <TableRow className="border-border text-subtle border-b text-left">
              <TableHead className="p-3 font-normal">{heading}</TableHead>
              <TableHead className="p-3 text-right font-normal">Won</TableHead>
              <TableHead className="p-3 text-right font-normal">Lost</TableHead>
              <TableHead className="p-3 text-right font-normal">
                Won value
              </TableHead>
              <TableHead className="p-3 text-right font-normal">
                Win rate
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.key}
                className="border-border border-b last:border-b-0"
              >
                <TableCell className="text-foreground p-3">{row.key}</TableCell>
                <TableCell className="p-3 text-right tabular-nums">
                  {row.won}
                </TableCell>
                <TableCell className="p-3 text-right tabular-nums">
                  {row.lost}
                </TableCell>
                <TableCell className="p-3 text-right tabular-nums">
                  {money(row.wonValueMinor)}
                </TableCell>
                <TableCell className="p-3 text-right tabular-nums">
                  {/* Null is "nothing was decided", which is not 0%. */}
                  {row.winRate === null ? "—" : `${row.winRate}%`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export default function WinLoss({ report }: { report: WinLossReport }) {
  const decided = report.totals.won + report.totals.lost;

  return (
    <div className="flex flex-col gap-6">
      <ReportHeader
        title="Win & loss"
        description={`Deals that closed in the last ${WIN_LOSS_MONTHS} months, by the month they closed in and by who owned them. Open deals are left out: they have not been won or lost, and counting them either way reports a result that has not happened.`}
      />

      <Figures
        figures={[
          { value: String(report.totals.won), label: "won" },
          { value: String(report.totals.lost), label: "lost" },
          { value: money(report.totals.wonValueMinor), label: "won value" },
          {
            value:
              report.totals.winRate === null
                ? "—"
                : `${report.totals.winRate}%`,
            label: "win rate",
          },
        ]}
      />

      {decided === 0 ? (
        <Empty>
          Nothing has closed in the last {WIN_LOSS_MONTHS} months, so there is
          no rate to report. Move a deal into a won or lost stage and it will
          appear here.
        </Empty>
      ) : (
        <>
          <BreakdownTable
            caption="By month"
            heading="Month"
            rows={report.byMonth}
          />
          <BreakdownTable
            caption="By owner"
            heading="Owner"
            rows={report.byOwner}
          />
        </>
      )}
    </div>
  );
}
