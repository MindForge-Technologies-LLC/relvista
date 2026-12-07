import "server-only";
import { withOrg } from "@/lib/db/client";
import type { CountKey } from "@/lib/navigation";

/**
 * The numbers beside the sidebar items.
 *
 * Counted, every time, from the rows that are actually there. The sidebar
 * used to show `BASE_COMPANY_COUNT + companies.length` with
 * `BASE_COMPANY_COUNT = 223`, so an account with eighteen companies reported
 * 241 — and Contacts and Forecast were the literals 38 and 9. A number in a
 * CRM that nobody can trace to a row is worse than no number.
 *
 * One statement, four scalar subqueries, all scoped. Cheap enough to run on
 * every page because the sidebar renders on every page.
 */
export type NavCounts = Partial<Record<CountKey, number>>;

export async function navCounts(orgId: number): Promise<NavCounts> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      companies: number;
      contacts: number;
      deals: number;
      activities: number;
    }>(
      `SELECT
         (SELECT count(*)::int FROM companies  WHERE deleted_at IS NULL) AS companies,
         (SELECT count(*)::int FROM contacts   WHERE deleted_at IS NULL) AS contacts,
         -- Open deals only: a board badge counting closed-won from 2019 is
         -- not a number anybody acts on.
         (SELECT count(*)::int FROM deals d
            JOIN pipeline_stages s ON s.id = d.stage_id
           WHERE d.deleted_at IS NULL AND d.closed_at IS NULL
             AND s.outcome = 'open')                                     AS deals,
         (SELECT count(*)::int FROM activities
           WHERE occurred_at >= now() - interval '30 days')              AS activities`,
    );

    const row = rows[0];
    return {
      companies: row?.companies ?? 0,
      contacts: row?.contacts ?? 0,
      deals: row?.deals ?? 0,
      activities: row?.activities ?? 0,
    };
  });
}
