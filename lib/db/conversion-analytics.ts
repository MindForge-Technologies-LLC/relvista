import "server-only";
import { withOrg } from "./client";
/** Historical stage visits count each deal once. Durations use recorded
 * transitions, not the unrelated date edits also kept in deal_changes. */
export async function conversionAnalytics(org: number) {
  return withOrg(org, async (tx) => {
    const sources = (
      await tx.query<{
        source: string;
        leads: number;
        qualified: number;
        converted: number;
        won: number;
        wonMinor: string;
      }>(
        `SELECT l.source,count(*)::int AS leads,count(*) FILTER(WHERE l.status IN ('qualified','converted'))::int AS qualified,count(*) FILTER(WHERE l.status='converted')::int AS converted,count(*) FILTER(WHERE s.outcome='won' AND d.deleted_at IS NULL)::int AS won,coalesce(sum(d.value_minor) FILTER(WHERE s.outcome='won' AND d.deleted_at IS NULL),0)::text AS "wonMinor" FROM leads l LEFT JOIN deals d ON d.id=l.converted_deal_id LEFT JOIN pipeline_stages s ON s.id=d.stage_id WHERE l.deleted_at IS NULL GROUP BY l.source ORDER BY count(*) DESC,l.source`,
      )
    ).rows;
    const stages = (
      await tx.query<{
        pipeline: string;
        stage: string;
        visits: number;
        averageDays: string;
      }>(`WITH moves AS (
 SELECT deal_id,old_stage_id,new_stage_id,changed_at,id,row_number() OVER(PARTITION BY deal_id ORDER BY changed_at,id) AS n FROM deal_changes WHERE old_stage_id IS DISTINCT FROM new_stage_id
 ), visits AS (
 SELECT d.id AS deal_id,d.pipeline_id,coalesce(m.old_stage_id,d.stage_id) AS stage_id,d.created_at AS entered_at,coalesce(m.changed_at,now()) AS left_at FROM deals d LEFT JOIN moves m ON m.deal_id=d.id AND m.n=1 WHERE d.deleted_at IS NULL
 UNION ALL
 SELECT d.id,d.pipeline_id,m.new_stage_id,m.changed_at,coalesce(lead(m.changed_at) OVER(PARTITION BY m.deal_id ORDER BY m.changed_at,m.id),now()) FROM moves m JOIN deals d ON d.id=m.deal_id WHERE d.deleted_at IS NULL
 ) SELECT p.name AS pipeline,s.name AS stage,count(DISTINCT v.deal_id)::int AS visits,round(avg(extract(epoch FROM v.left_at-v.entered_at)/86400)::numeric,2)::text AS "averageDays" FROM visits v JOIN pipeline_stages s ON s.id=v.stage_id JOIN pipelines p ON p.id=v.pipeline_id GROUP BY p.id,p.name,s.id,s.name,s.position ORDER BY p.name,s.position`)
    ).rows;
    return { sources, stages };
  });
}
