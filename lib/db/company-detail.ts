import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * The numbers behind the company detail panel.
 *
 * ## What they were
 *
 * Three functions in `lib/companies.ts` over one fixture row:
 *
 *   discovery:   winProbability * 0.372
 *   evaluation:  winProbability * 0.651
 *   procurement: winProbability * 0.372
 *   total:       openDeals * 15
 *   touches:     openDeals * 4
 *
 * So "Pipeline health" restated the win probability three times under stage
 * names no workspace has, and "Activity trend" was a deal count times fifteen
 * — a panel whose every figure moved only when the deal count did, and whose
 * two window selectors changed nothing at all.
 *
 * ## The window is the parameter
 *
 * `days` is the only thing the client chooses, and it is checked against
 * WINDOW_DAYS rather than trusted: it reaches `make_interval` as a bound
 * integer, and the bucket width that goes with it is picked here, not there.
 *
 * ## Why the totals and the sparkline share one set of bounds
 *
 * They are computed from the same `lo`/`hi` and the same bucket width, so the
 * headline count is exactly the sum of the bars under it. Counting the
 * headline over a rolling 7×24h while bucketing by calendar day puts an
 * activity from this morning in the total and in no bar, and then the chart
 * and the number above it disagree by one for a day.
 *
 * Buckets are calendar days up to a month and calendar weeks beyond it.
 * Twelve equal slices of an arbitrary window would put "Thursday" in two
 * different bars depending on which window you picked.
 */

export const WINDOW_DAYS = [7, 30, 90] as const;

export type WindowDays = (typeof WINDOW_DAYS)[number];

export function isWindowDays(value: number): value is WindowDays {
  return (WINDOW_DAYS as readonly number[]).includes(value);
}

export type HealthStage = {
  stageId: number;
  name: string;
  pipelineName: string;
  /** The stage's default probability, which is what its position is worth. */
  probability: number;
  deals: number;
  valueMinor: number;
  /** Share of this account's open pipeline value, 0–100. */
  sharePercent: number;
};

export type ActivityCounts = {
  total: number;
  calls: number;
  emails: number;
  meetings: number;
  notes: number;
  tasks: number;
};

export type CompanyDetail = {
  openDeals: number;
  openValueMinor: number;
  /** 0–100, weighted by deal value — the same figure the table column shows. */
  winProbability: number;
  /** Every open stage of every pipeline this account has an open deal in. */
  stages: HealthStage[];
  activity: ActivityCounts;
  /** One count per bucket, oldest first. Zeros included. */
  trend: number[];
  bucket: "day" | "week";
  windowDays: WindowDays;
};

type DbTotals = {
  open_deals: number;
  open_value_minor: string;
  win_probability: number;
};

type DbStage = {
  id: string;
  name: string;
  pipeline_name: string;
  probability: number;
  deals: number;
  value_minor: string;
};

type DbActivity = {
  total: number;
  calls: number;
  emails: number;
  meetings: number;
  notes: number;
  tasks: number;
};

/**
 * Null when the company is not this organisation's, or is deleted.
 *
 * Both answer the same way on purpose. The id comes from a click in a list
 * the session was served, so a miss means the row moved or the id was
 * guessed; neither deserves a different message.
 */
export async function companyDetail(
  orgId: number,
  companyId: number,
  days: WindowDays,
): Promise<CompanyDetail | null> {
  const bucket = days <= 31 ? "day" : "week";
  const step = bucket === "day" ? "1 day" : "1 week";

  return withOrg(orgId, async (tx) => {
    /*
     * The account exists, and what its open deals come to.
     *
     * LATERAL so the aggregate runs once per company rather than joining
     * deals to the outer row — the same shape `listCompanies` uses, and for
     * the same reason: this grows an activity count below it.
     */
    const totals = await tx.query<DbTotals>(
      `SELECT coalesce(d.open_deals, 0)       AS open_deals,
              coalesce(d.open_value_minor, 0) AS open_value_minor,
              coalesce(d.win_probability, 0)  AS win_probability
         FROM companies c
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS open_deals,
                  sum(dl.value_minor) AS open_value_minor,
                  /*
                   * Value-weighted. A $500k deal at 20% and a $5k deal at 90%
                   * average to 55%, which describes neither.
                   */
                  CASE WHEN sum(dl.value_minor) > 0
                       THEN round(sum(dl.probability * dl.value_minor)::numeric
                                  / sum(dl.value_minor))
                       ELSE round(avg(dl.probability))
                  END::int AS win_probability
             FROM deals dl
             JOIN pipeline_stages s ON s.id = dl.stage_id
            WHERE dl.company_id = c.id
              AND dl.deleted_at IS NULL
              AND dl.closed_at IS NULL
              AND s.outcome = 'open'
         ) d ON true
        WHERE c.id = $1::bigint AND c.deleted_at IS NULL
        LIMIT 1`,
      [companyId],
    );

    const row = totals.rows[0];
    if (!row) return null;

    /*
     * The stages, including the empty ones.
     *
     * Restricted to pipelines where this account has an open deal, because
     * showing every stage in the workspace would put another team's board
     * under this company's name. The empty stages of a board it *is* on are
     * the point: "nothing in Negotiation" is the finding.
     *
     * Grouped by stage id rather than name. Two pipelines both have a
     * "Discovery", and collapsing them would add up deals from two different
     * boards into one bar.
     */
    const stages = await tx.query<DbStage>(
      `SELECT s.id, s.name, s.probability, p.name AS pipeline_name,
              count(d.id)::int AS deals,
              coalesce(sum(d.value_minor), 0) AS value_minor
         FROM pipeline_stages s
         JOIN pipelines p ON p.id = s.pipeline_id AND p.deleted_at IS NULL
         LEFT JOIN deals d
           ON d.stage_id = s.id
          AND d.company_id = $1::bigint
          AND d.deleted_at IS NULL
          AND d.closed_at IS NULL
        WHERE s.deleted_at IS NULL
          AND s.outcome = 'open'
          AND s.pipeline_id IN (
            SELECT dx.pipeline_id
              FROM deals dx
              JOIN pipeline_stages sx ON sx.id = dx.stage_id
             WHERE dx.company_id = $1::bigint
               AND dx.deleted_at IS NULL
               AND dx.closed_at IS NULL
               AND sx.outcome = 'open')
        GROUP BY s.id, s.name, s.probability, p.name, p.position, s.position
        ORDER BY p.position, s.position, s.id`,
      [companyId],
    );

    const activity = await tx.query<DbActivity>(
      `WITH bounds AS (
         SELECT date_trunc($2, now() - make_interval(days => $3::int - 1)) AS lo,
                date_trunc($2, now()) + $4::interval                       AS hi
       )
       SELECT count(*)::int                                      AS total,
              count(*) FILTER (WHERE a.kind = 'call')::int        AS calls,
              count(*) FILTER (WHERE a.kind = 'email')::int       AS emails,
              count(*) FILTER (WHERE a.kind = 'meeting')::int     AS meetings,
              count(*) FILTER (WHERE a.kind = 'note')::int        AS notes,
              count(*) FILTER (WHERE a.kind = 'task')::int        AS tasks
         FROM activities a, bounds b
        WHERE (a.company_id = $1::bigint OR a.company_id IN (SELECT id FROM companies WHERE merged_into_id=$1::bigint))
          AND a.occurred_at >= b.lo
          AND a.occurred_at <  b.hi`,
      [companyId, bucket, days, step],
    );

    /*
     * Buckets from a series, so a week with nothing in it is a zero rather
     * than a missing point — otherwise the line joins across the gap and a
     * quiet month looks busy.
     *
     * Joined on a half-open range rather than date_trunc(occurred_at), so
     * every activity lands in exactly one bucket and the index on
     * (org_id, company_id, occurred_at) is usable.
     */
    const trend = await tx.query<{ n: number }>(
      `WITH bounds AS (
         SELECT date_trunc($2, now() - make_interval(days => $3::int - 1)) AS lo,
                date_trunc($2, now()) + $4::interval                       AS hi
       )
       SELECT count(a.id)::int AS n
         FROM bounds b,
              generate_series(b.lo, b.hi - $4::interval, $4::interval) AS g(bucket)
         LEFT JOIN activities a
           ON (a.company_id = $1::bigint OR a.company_id IN (SELECT id FROM companies WHERE merged_into_id=$1::bigint))
          AND a.occurred_at >= g.bucket
          AND a.occurred_at <  g.bucket + $4::interval
        GROUP BY g.bucket
        ORDER BY g.bucket`,
      [companyId, bucket, days, step],
    );

    const counts = activity.rows[0];
    const openValueMinor = Number(row.open_value_minor);

    return {
      openDeals: row.open_deals,
      openValueMinor,
      winProbability: row.win_probability,
      stages: stages.rows.map((s) => {
        const valueMinor = Number(s.value_minor);
        return {
          stageId: Number(s.id),
          name: s.name,
          pipelineName: s.pipeline_name,
          probability: s.probability,
          deals: s.deals,
          valueMinor,
          // Share of value, not of deal count: one $2m deal in Negotiation is
          // the account, and three $5k deals in Discovery are not.
          sharePercent:
            openValueMinor > 0
              ? Math.round((valueMinor / openValueMinor) * 100)
              : 0,
        };
      }),
      activity: {
        total: counts?.total ?? 0,
        calls: counts?.calls ?? 0,
        emails: counts?.emails ?? 0,
        meetings: counts?.meetings ?? 0,
        notes: counts?.notes ?? 0,
        tasks: counts?.tasks ?? 0,
      },
      trend: trend.rows.map((r) => r.n),
      bucket,
      windowDays: days,
    };
  });
}
