import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * The organisation's pipelines.
 *
 * The sidebar listed three — "North America", "EMEA Enterprise", "APAC
 * Expansion" — none of which existed. Every deal pointed at the one pipeline
 * sign-up created. These are rows now, so the list is however many the team
 * has made and the labels are theirs.
 */

export type PipelineSummary = {
  id: number;
  name: string;
  isDefault: boolean;
  position: number;
  /** Open deals and their value, so the sidebar entry means something. */
  deals: number;
  valueMinor: number;
};

export async function listPipelines(orgId: number): Promise<PipelineSummary[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      is_default: boolean;
      position: number;
      deals: string;
      value_minor: string;
    }>(
      `SELECT p.id, p.name, p.is_default, p.position,
              coalesce(d.deals, 0)       AS deals,
              coalesce(d.value_minor, 0) AS value_minor
         FROM pipelines p
         LEFT JOIN LATERAL (
           SELECT count(*) AS deals, sum(dl.value_minor) AS value_minor
             FROM deals dl
             JOIN pipeline_stages s ON s.id = dl.stage_id
            WHERE dl.pipeline_id = p.id
              AND dl.deleted_at IS NULL AND dl.closed_at IS NULL
              AND s.outcome = 'open'
         ) d ON true
        WHERE p.deleted_at IS NULL
        ORDER BY p.is_default DESC, p.position, p.id`,
    );

    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      isDefault: r.is_default,
      position: r.position,
      deals: Number(r.deals),
      valueMinor: Number(r.value_minor),
    }));
  });
}

/**
 * A new pipeline, with the default seven stages.
 *
 * The stages come from `app_create_pipeline`, which is also what sign-up
 * calls — one template, in the schema, rather than a second copy here that
 * would drift the first time somebody changed the other.
 */
export async function createPipeline(
  orgId: number,
  userId: number,
  name: string,
): Promise<{ id: number }> {
  return withOrg(
    orgId,
    async (tx) => {
      const { rows } = await tx.query<{ app_create_pipeline: string }>(
        "SELECT app_create_pipeline($1, $2, false)",
        [orgId, name],
      );
      return { id: Number(rows[0]!.app_create_pipeline) };
    },
    userId,
  );
}
