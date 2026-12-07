import type { ReactNode } from "react";
import type { opportunityList } from "@/lib/db/opportunities";
import Button from "@/components/_ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
export default function OpportunityTable({
  rows,
  empty,
}: {
  rows: Awaited<ReturnType<typeof opportunityList>>;
  /** What to say when there is nothing to list; the caller knows why. */
  empty?: ReactNode;
}) {
  // An empty table with six column headings reads as something that failed to
  // load. Whoever rendered this knows whether it is an empty workspace, an
  // empty filter or a clean review, so they supply the sentence.
  if (rows.length === 0 && empty) return <>{empty}</>;
  return (
    <div className="overflow-x-auto">
      {/* Cells never wrap, so on a phone this table is wider than the
         screen. It scrolls inside its own box, as the report tables do,
         rather than dragging the whole page and its filters sideways. */}
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Opportunity",
              "Owner",
              "Value (USD)",
              "Close / slippage",
              "Next action",
              "",
            ].map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((d) => (
            <TableRow key={d.id}>
              <TableCell>
                <Button size="sm" variant="subtle" href={`/deals/${d.id}`}>
                  {d.name}
                </Button>
                <div className="text-subtle text-xs">
                  {d.company} · {d.stage}
                </div>
              </TableCell>
              <TableCell>{d.owner ?? "Unassigned"}</TableCell>
              <TableCell>
                {(Number(d.valueMinor) / 100).toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                })}
              </TableCell>
              <TableCell>
                {d.close ?? "No close date"}
                {d.slips > 0 && (
                  <p className="text-danger text-xs">{d.slips} postponements</p>
                )}
              </TableCell>
              <TableCell>
                {d.taskId ? (
                  <>
                    <Button
                      size="sm"
                      variant="subtle"
                      href={`/tasks/${d.taskId}`}
                    >
                      {d.task}
                    </Button>
                    <p className="text-subtle text-xs">
                      {d.assignee ?? "Unassigned"} · {d.due ?? "No due date"}
                    </p>
                  </>
                ) : (
                  <span className="text-danger">No next action</span>
                )}
              </TableCell>
              <TableCell>
                <Button
                  size="sm"
                  variant="secondary"
                  href={`/tasks/new?deal=${d.id}`}
                >
                  Assign next step
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
