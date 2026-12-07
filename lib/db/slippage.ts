import "server-only";
import { withOrg } from "@/lib/db/client";

export const SLIPPAGE_DAYS = 90;
export const SLIPPAGE_LIMIT = 200;

export type SlippingDeal = {
  id: string;
  pipelineId: string;
  name: string;
  company: string;
  owner: string | null;
  stage: string;
  valueMinor: string;
  currency: string;
  expectedClose: string | null;
  previousClose: string;
  postponedTo: string;
  lastPostponedAt: string;
  postponements: number;
  daysPushed: number;
};

export type SlippageReport = {
  deals: SlippingDeal[];
  matched: number;
  postponements: number;
  daysPushed: number;
};

/** A postponement needs two known dates. Setting a first date or removing
 * one remains visible in history but does not invent a duration of slippage.
 * Totals cover all matches, even when the table is capped.
 */
export async function slippingDeals(orgId: number): Promise<SlippageReport> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<SlippageReport>(
      `WITH postponements AS (
         SELECT h.*,
                count(*) OVER (PARTITION BY deal_id)::int AS postponements,
                sum(new_expected_close - old_expected_close)
                  OVER (PARTITION BY deal_id)::int AS days_pushed,
                row_number() OVER (PARTITION BY deal_id ORDER BY id DESC) AS latest
           FROM deal_changes h
          WHERE h.new_expected_close > h.old_expected_close
            AND h.changed_at >= now() - make_interval(days => $1)
       ), eligible AS (
         SELECT d.id::text, d.pipeline_id::text AS "pipelineId", d.name, c.name AS company, u.name AS owner,
                s.name AS stage, d.value_minor::text AS "valueMinor", d.currency,
                to_char(d.expected_close, 'YYYY-MM-DD') AS "expectedClose",
                to_char(h.old_expected_close, 'YYYY-MM-DD') AS "previousClose",
                to_char(h.new_expected_close, 'YYYY-MM-DD') AS "postponedTo",
                h.changed_at AS "lastPostponedAt", h.postponements,
                h.days_pushed AS "daysPushed"
           FROM postponements h JOIN deals d ON d.id = h.deal_id
           JOIN companies c ON c.id = d.company_id
           JOIN pipeline_stages s ON s.id = d.stage_id
           LEFT JOIN users u ON u.id = d.owner_id
          WHERE h.latest = 1 AND d.deleted_at IS NULL AND c.deleted_at IS NULL
            AND d.closed_at IS NULL AND s.outcome = 'open'
       )
       SELECT count(*)::int AS matched,
              coalesce(sum(postponements), 0)::int AS postponements,
              coalesce(sum("daysPushed"), 0)::int AS "daysPushed",
              coalesce((SELECT jsonb_agg(page) FROM (
                SELECT * FROM eligible ORDER BY "daysPushed" DESC, id::bigint LIMIT $2
              ) page), '[]'::jsonb) AS deals
         FROM eligible`, [SLIPPAGE_DAYS, SLIPPAGE_LIMIT],
    );
    return rows[0]!;
  });
}
