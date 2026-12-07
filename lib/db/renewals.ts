import "server-only";
import { withOrg } from "./client";
import { insertNotification } from "./notifications";

/**
 * Turning a renewal date into something somebody is asked to do.
 *
 * A won deal can carry the date its contract comes up again. A date on a
 * record reminds nobody: it has to become a task with an owner and a due date,
 * early enough to act on, and after that the existing machinery takes over —
 * the task appears on the board and in the weekly review, and the reminder
 * sweep emails its assignee when it falls due.
 *
 * This runs from the scheduler, once per workspace per sweep. It is safe to
 * run twice at once and safe to run again after a crash: the deal rows are
 * locked with SKIP LOCKED so two sweeps never work the same deal, and the
 * receipt in `deal_renewal_reminders` is keyed by (deal, renewal date) so a
 * second pass finds nothing left to do. Moving the renewal date is a different
 * key, which is how a rescheduled renewal earns a fresh reminder without
 * anything having to be reset.
 *
 * It does not write to `deals`. The receipt lives in its own table precisely
 * so that this job never bumps a deal's revision and hands somebody a
 * stale-edit conflict for a change they did not make.
 */
export const RENEWAL_LEAD_DAYS = 30;
/** The follow-up is due this long before the renewal, or today if that has passed. */
export const RENEWAL_TASK_LEAD_DAYS = 14;

const TODAY =
  "(now() AT TIME ZONE (SELECT timezone FROM organisations LIMIT 1))::date";

export async function scheduleRenewalReminders(org: number): Promise<number> {
  return withOrg(org, async (tx) => {
    const due = await tx.query<{
      id: string;
      company_id: string;
      name: string;
      owner_id: string | null;
      renewal_on: string;
      task_due: string;
    }>(
      `SELECT d.id, d.company_id, d.name, d.owner_id,
              to_char(d.renewal_on, 'YYYY-MM-DD') AS renewal_on,
              to_char(greatest(${TODAY}, d.renewal_on - ${RENEWAL_TASK_LEAD_DAYS}), 'YYYY-MM-DD') AS task_due
         FROM deals d
         JOIN pipeline_stages s ON s.id = d.stage_id
         JOIN companies c ON c.id = d.company_id
        WHERE d.deleted_at IS NULL AND c.deleted_at IS NULL AND s.outcome = 'won'
          AND d.renewal_on IS NOT NULL
          AND d.renewal_on <= ${TODAY} + ${RENEWAL_LEAD_DAYS}
          AND NOT EXISTS (SELECT 1 FROM deal_renewal_reminders r
                           WHERE r.deal_id = d.id AND r.renewal_on = d.renewal_on)
        ORDER BY d.renewal_on, d.id
        LIMIT 100
          FOR UPDATE OF d SKIP LOCKED`,
    );
    for (const deal of due.rows) {
      const task = await tx.query<{ id: string }>(
        `INSERT INTO tasks (org_id, company_id, deal_id, assignee_id, title, description, due_on, priority)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, 'high') RETURNING id`,
        [
          org,
          deal.company_id,
          deal.id,
          deal.owner_id,
          `Renewal on ${deal.renewal_on}: ${deal.name}`.slice(0, 200),
          "Created automatically from the renewal date on this deal. Confirm the customer intends to renew, and what is changing.",
          deal.task_due,
        ],
      );
      await tx.query(
        `INSERT INTO deal_renewal_reminders (org_id, deal_id, renewal_on, task_id)
         VALUES ($1, $2, $3::date, $4)`,
        [org, deal.id, deal.renewal_on, task.rows[0]!.id],
      );
      // Addressed to the owner when there is one, and to the workspace when
      // there is not — an unowned renewal is exactly the one nobody is
      // watching, so it should not be the one that stays silent.
      await insertNotification(tx, org, {
        kind: "alert",
        userId: deal.owner_id === null ? null : Number(deal.owner_id),
        companyId: Number(deal.company_id),
        dealId: Number(deal.id),
        message: `Renewal coming up on ${deal.renewal_on}: ${deal.name}`,
      });
    }
    return due.rows.length;
  });
}

/** Won deals renewing soon, for the weekly review. Derived, never stored. */
export async function upcomingRenewals(org: number, withinDays = 60) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{
          id: number;
          name: string;
          company: string;
          owner: string | null;
          renewalOn: string;
          valueMinor: string;
          overdue: boolean;
        }>(
          `SELECT d.id::float8 AS id, d.name, c.name AS company, u.name AS owner,
                  to_char(d.renewal_on, 'YYYY-MM-DD') AS "renewalOn",
                  d.value_minor::text AS "valueMinor",
                  d.renewal_on < ${TODAY} AS overdue
             FROM deals d
             JOIN pipeline_stages s ON s.id = d.stage_id
             JOIN companies c ON c.id = d.company_id
             LEFT JOIN users u ON u.id = d.owner_id
            WHERE d.deleted_at IS NULL AND c.deleted_at IS NULL AND s.outcome = 'won'
              AND d.renewal_on IS NOT NULL
              AND d.renewal_on <= ${TODAY} + $1::int
            ORDER BY d.renewal_on, d.id
            LIMIT 50`,
          [withinDays],
        )
      ).rows,
  );
}
