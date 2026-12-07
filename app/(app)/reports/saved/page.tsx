import { planGate } from "@/components/billing/upgrade-notice";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { listSavedReports, reportOptions } from "@/lib/db/saved-reports";
import SavedReportControls from "@/components/reports/saved-report-controls";
import { Empty, ReportHeader } from "@/components/reports/report-shell";

export default async function SavedReportsPage() {
  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "savedReports");
  if (locked) return locked;
  const [reports, options, billing] = await Promise.all([
    listSavedReports(context.org.id),
    reportOptions(context.org.id),
    billingFor(context.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        <ReportHeader
          title="Saved reports"
          description="Shared deal reports for your workspace. Each report stores its filters and calculates results from current deals when opened."
        />
        {context.org.role !== "viewer" && billing.writable && (
          <SavedReportControls options={options} />
        )}
        {!reports.length ? (
          <Empty>
            No saved reports yet. Choose the filters above and save them: a
            report stores its filters, not its results, so it is recomputed
            from current deals every time it is opened.
          </Empty>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {reports.map((report) => (
              <li
                key={report.id}
                className="border-border bg-card rounded-lg border p-4"
              >
                <Link
                  className="font-medium underline underline-offset-4"
                  href={`/reports/saved/${report.id}`}
                >
                  {report.name}
                </Link>
                <p className="text-subtle mt-2 text-[12px]">
                  Updated {report.updatedAt.slice(0, 10)} · shared with this
                  workspace
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
