import { planGate } from "@/components/billing/upgrade-notice";
import { withOrg } from "@/lib/db/client";
import ReportSchedule from "@/components/reports/report-schedule";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import {
  getSavedReport,
  reportOptions,
  runSavedReport,
} from "@/lib/db/saved-reports";
import { positiveId } from "@/lib/report-filters";
import SavedReportControls from "@/components/reports/saved-report-controls";
import SavedReportResults from "@/components/reports/saved-report-results";
import { ReportHeader } from "@/components/reports/report-shell";
import Button from "@/components/_ui/button";

export default async function SavedReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "savedReports");
  if (locked) return locked;
  const id = Number((await params).id);
  if (!positiveId(id)) notFound();
  const report = await getSavedReport(context.org.id, id);
  if (!report) notFound();
  const [result, options, billing] = await Promise.all([
    runSavedReport(context.org.id, report.filters),
    reportOptions(context.org.id),
    billingFor(context.org.id),
  ]);
  const cadence = await withOrg(
    context.org.id,
    async (tx) =>
      (
        await tx.query<{ cadence: string }>(
          "SELECT cadence FROM report_schedules WHERE report_id=$1 AND user_id=$2 AND enabled",
          [id, context.user.id],
        )
      ).rows[0]?.cadence ?? "off",
  );
  const f = report.filters;
  const pipeline =
    f.pipelineId === null
      ? "All pipelines"
      : (options.pipelines.find((p) => p.id === f.pipelineId)?.name ??
        "Unavailable pipeline");
  const owner =
    f.owner === "all"
      ? "All owners"
      : f.owner === "unassigned"
        ? "Unassigned"
        : (options.members.find((m) => m.id === f.owner)?.name ??
          "Unavailable owner");
  const dates =
    f.close === "any"
      ? "Any close date"
      : f.close === "missing"
        ? "No close date"
        : `Expected close: ${f.from ?? "any start"} through ${f.to ?? "any end"}`;
  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-8">
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <Link
          href="/reports/saved"
          className="text-subtle text-[13px] underline"
        >
          All saved reports
        </Link>
        <ReportHeader
          title={report.name}
          description={`${pipeline} · ${owner} · ${f.outcome === "all" ? "All outcomes" : f.outcome} · ${f.currency ?? "All currencies"} · ${dates}. Results reflect current deals.`}
        />
        {context.org.role !== "viewer" && billing.writable && (
          <SavedReportControls
            key={`${id}:${report.revision}`}
            report={report}
            options={options}
          />
        )}
        <ReportSchedule reportId={id} cadence={cadence} />
        {result.available && result.matched > 0 && (
          <div>
            <Button
              href={`/api/exports/reports/${id}`}
              variant="secondary"
              size="sm"
            >
              Export {result.matched} {result.matched === 1 ? "deal" : "deals"}{" "}
              as CSV
            </Button>
          </div>
        )}
        <SavedReportResults result={result} />
      </div>
    </section>
  );
}
