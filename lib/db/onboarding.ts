import "server-only";
import { withOrg } from "@/lib/db/client";
import type { ChecklistProgress } from "@/lib/onboarding";

/**
 * Getting-started progress, derived from the rows every time.
 *
 * Never stored (AGENTS.md rule 7): a "first deal created" flag would still
 * say done after the deal was archived. Each answer is an EXISTS over live
 * rows in this workspace, one statement, scoped by `withOrg` like every
 * other read. Sample data counts — loading the sample pipeline is a
 * legitimate way to see what a deal looks like — so the checklist reflects
 * what is in front of the person, which is what they are being guided
 * through.
 */
export async function gettingStartedProgress(
  orgId: number,
): Promise<ChecklistProgress> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<ChecklistProgress>(
      `SELECT
         EXISTS (SELECT 1 FROM companies WHERE deleted_at IS NULL) AS company,
         EXISTS (SELECT 1 FROM deals     WHERE deleted_at IS NULL) AS deal,
         EXISTS (SELECT 1 FROM tasks     WHERE deleted_at IS NULL) AS task,
         EXISTS (SELECT 1 FROM forecast_targets)                   AS target,
         (SELECT count(*) FROM memberships) > 1
           OR EXISTS (SELECT 1 FROM invitations
                       WHERE revoked_at IS NULL)                   AS team`,
    );
    return rows[0];
  });
}
