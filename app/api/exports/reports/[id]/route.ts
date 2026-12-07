import { featureError } from "@/lib/db/billing";
import { requireContext } from "@/lib/auth/context";
import { getSavedReport, runSavedReport } from "@/lib/db/saved-reports";
import { positiveId } from "@/lib/report-filters";
import { toCsv } from "@/lib/csv";
import { minorToDecimal } from "@/lib/money";

/**
 * A saved report, as a file.
 *
 * The page shows the largest two hundred matches and says when there are
 * more. That is right for reading and wrong for anyone who has to take the
 * list somewhere else — a board pack, a spreadsheet, a meeting — so this
 * returns every match up to a ceiling, using the same filters and the same
 * query the page runs. It does not re-implement the report: a second query
 * that is supposed to agree with the first is how an export and a screen end
 * up showing different totals.
 *
 * Money leaves as an exact decimal string built from the integer minor units.
 * Dividing by a hundred in floating point is fine on a screen and is not fine
 * in a file somebody is about to sum.
 */
const EXPORT_LIMIT = 10_000;

function filename(name: string) {
  // The report's own name, reduced to what is safe in a header and a
  // filesystem. A name that reduces to nothing still gets a usable file.
  const safe = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${safe || "report"}.csv`;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const context = await requireContext();
  if (!context) return new Response("Unauthorized", { status: 401 });
  const planError = await featureError(context.org.id, "savedReports");
  if (planError) return new Response(planError, { status: 403 });
  const id = Number((await params).id);
  if (!positiveId(id)) return new Response("Not found", { status: 404 });
  const report = await getSavedReport(context.org.id, id);
  // Row-level security has already removed another workspace's report from
  // view, so "no report" covers both a bad id and somebody else's.
  if (!report) return new Response("Not found", { status: 404 });
  const result = await runSavedReport(
    context.org.id,
    report.filters,
    EXPORT_LIMIT,
  );
  return new Response(
    toCsv([
      [
        "Deal",
        "Account",
        "Owner",
        "Stage",
        "Outcome",
        "Value",
        "Currency",
        "Expected close",
      ],
      ...result.deals.map((deal) => [
        deal.name,
        deal.company,
        deal.owner ?? "",
        deal.stage,
        deal.outcome,
        minorToDecimal(deal.valueMinor),
        deal.currency,
        deal.expectedClose ?? "",
      ]),
    ]),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename(report.name)}"`,
        "Cache-Control": "private, no-store",
      },
    },
  );
}
