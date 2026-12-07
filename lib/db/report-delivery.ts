import "server-only";
import { withOrg } from "./client";
import { deliveryConfigured, emailParts, enqueueDelivery } from "./delivery";
import { renderEmail } from "@/lib/email/layout";
import { parseReportFilters } from "@/lib/report-filters";
import { runSavedReport } from "./saved-reports";
export async function scheduleReportDeliveries(org: number) {
  if (!deliveryConfigured()) return 0;
  const schedules = await withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{
          id: number;
          reportId: number;
          userId: number;
          name: string;
          email: string;
          filters: unknown;
          period: string;
        }>(
          `SELECT s.id::float8 AS id,s.report_id::float8 AS "reportId",s.user_id::float8 AS "userId",r.name,r.filters,u.email,to_char(CASE WHEN s.cadence='weekly' THEN date_trunc('week',now() AT TIME ZONE o.timezone) ELSE (now() AT TIME ZONE o.timezone) END,'YYYY-MM-DD') AS period FROM report_schedules s JOIN saved_reports r ON r.id=s.report_id AND r.deleted_at IS NULL JOIN memberships m ON m.user_id=s.user_id AND m.deleted_at IS NULL JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL JOIN organisations o ON o.id=s.org_id LEFT JOIN delivery_preferences p ON p.user_id=s.user_id WHERE s.enabled AND coalesce(p.email_enabled,true)`,
        )
      ).rows,
  );
  let count = 0;
  for (const s of schedules) {
    const filters = parseReportFilters(s.filters);
    if (!filters) continue;
    const result = await runSavedReport(org, filters);
    if (!result.available) continue;
    await withOrg(org, (tx) =>
      enqueueDelivery(tx, org, {
        kind: "report",
        reportScheduleId: s.id,
        key: `report:${s.id}:${s.period}`,
        userId: s.userId,
        recipient: s.email,
        subject: `Report: ${s.name}`,
        ...emailParts(
          renderEmail({
            preheader: `${result.matched} matching deals in ${s.name}.`,
            heading: s.name,
            paragraphs: ["Your scheduled report, run against the deals as they stand now."],
            details: [
              ["Matching deals", String(result.matched)],
              ...result.totals.map(
                (t) =>
                  [
                    t.currency,
                    `${(Number(t.valueMinor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ${t.count} deals (${t.won} won, ${t.lost} lost)`,
                  ] as [string, string],
              ),
            ],
            cta: {
              label: "Open the report",
              url: `${process.env.NEXT_PUBLIC_SITE_URL}/reports/saved/${s.reportId}`,
            },
            footnote: "You get this because the report is scheduled to you. Change or stop the schedule on the report.",
          }),
        ),
      }),
    );
    count++;
  }
  return count;
}
