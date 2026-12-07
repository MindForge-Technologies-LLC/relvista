"use server";
import { planRefusal } from "@/lib/auth/plan";
import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { id } from "@/lib/validation";
export async function scheduleReportAction(
  reportId: number,
  cadence: "daily" | "weekly" | "off",
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("savedReports");
  if (refused) return refused;
  const c = await requireContext();
  if (!c || !id(reportId) || !["daily", "weekly", "off"].includes(cadence))
    return { ok: false, error: "Invalid schedule." };
  const result = await withOrg(
    c.org.id,
    async (tx) => {
      if (
        !(
          await tx.query(
            "SELECT id FROM saved_reports WHERE id=$1 AND deleted_at IS NULL",
            [reportId],
          )
        ).rowCount
      )
        return { ok: false, error: "Report unavailable." };
      await tx.query(
        "INSERT INTO report_schedules(org_id,report_id,user_id,cadence,enabled) VALUES($1,$2,$3,$4,$5) ON CONFLICT(org_id,report_id,user_id) DO UPDATE SET cadence=excluded.cadence,enabled=excluded.enabled",
        [
          c.org.id,
          reportId,
          c.user.id,
          cadence === "off" ? "weekly" : cadence,
          cadence !== "off",
        ],
      );
      return { ok: true };
    },
    c.user.id,
  );
  refresh();
  return result;
}
