import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { toCsv } from "@/lib/csv";
export async function GET() {
  const c = await requireContext();
  if (!c) return new Response("Unauthorized", { status: 401 });
  const rows = await withOrg(
    c.org.id,
    async (tx) =>
      (
        await tx.query<{
          id: string;
          name: string;
          company: string;
          stage: string;
          owner: string | null;
          value: string;
          currency: string;
          close: string | null;
          lost_reason: string;
          archived: boolean;
        }>(
          `SELECT d.id,d.name,c.name AS company,s.name AS stage,u.name AS owner,(d.value_minor::numeric/100)::text AS value,d.currency,to_char(d.expected_close,'YYYY-MM-DD') AS close,d.lost_reason,d.deleted_at IS NOT NULL AS archived FROM deals d JOIN companies c ON c.id=d.company_id JOIN pipeline_stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=d.owner_id ORDER BY d.id`,
        )
      ).rows,
  );
  return new Response(
    toCsv([
      [
        "ID",
        "Deal",
        "Account",
        "Stage",
        "Owner",
        "Value",
        "Currency",
        "Close date",
        "Loss reason",
        "Archived",
      ],
      ...rows.map((r) => [
        r.id,
        r.name,
        r.company,
        r.stage,
        r.owner ?? "",
        r.value,
        r.currency,
        r.close ?? "",
        r.lost_reason,
        String(r.archived),
      ]),
    ]),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="deals.csv"',
        "Cache-Control": "private, no-store",
      },
    },
  );
}
