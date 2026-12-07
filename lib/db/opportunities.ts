import "server-only";
import { withOrg } from "./client";
import { day, id, text } from "@/lib/validation";
export async function opportunityList(
  org: number,
  stage: number | null = null,
  archived = false,
  page = 1,
  openOnly = false,
) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{
          id: number;
          name: string;
          company: string;
          stage: string;
          pipelineId: number;
          valueMinor: string;
          owner: string | null;
          close: string | null;
          total: number;
          taskId: number | null;
          task: string | null;
          due: string | null;
          assignee: string | null;
          slips: number;
        }>(
          `SELECT d.id::float8 AS id,d.name,c.name AS company,s.name AS stage,d.pipeline_id::float8 AS "pipelineId",d.value_minor::text AS "valueMinor",u.name AS owner,to_char(d.expected_close,'YYYY-MM-DD') AS close,count(*) OVER()::int AS total,
 t.id::float8 AS "taskId",t.title AS task,to_char(t.due_on,'YYYY-MM-DD') AS due,assignee.name AS assignee,
 (SELECT count(*)::int FROM deal_changes h WHERE h.deal_id=d.id AND h.new_expected_close>h.old_expected_close) AS slips
 FROM deals d JOIN companies c ON c.id=d.company_id JOIN pipeline_stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=d.owner_id
 LEFT JOIN LATERAL(SELECT * FROM tasks WHERE deal_id=d.id AND deleted_at IS NULL AND completed_at IS NULL ORDER BY due_on NULLS LAST,id LIMIT 1)t ON true LEFT JOIN users assignee ON assignee.id=t.assignee_id
 WHERE (d.deleted_at IS NOT NULL)=$1 AND c.deleted_at IS NULL AND ($2::bigint IS NULL OR d.stage_id=$2) AND (NOT $4::boolean OR s.outcome='open')
 ORDER BY d.expected_close NULLS FIRST,d.id LIMIT 100 OFFSET $3`,
          [archived, stage, Math.max(0, page - 1) * 100, openOnly],
        )
      ).rows,
  );
}
export async function opportunityDetail(org: number, deal: number) {
  return withOrg(org, async (tx) => {
    const row = (
      await tx.query<{
        id: number;
        name: string;
        revision: number;
        companyId: number;
        pipelineId: number;
        lostReason: string;
        archived: boolean;
        outcome: string;
        handoffAt: string | null;
        renewalOn: string | null;
      }>(
        `SELECT d.id::float8 AS id,d.name,d.revision,d.company_id::float8 AS "companyId",d.pipeline_id::float8 AS "pipelineId",d.lost_reason AS "lostReason",d.deleted_at IS NOT NULL AS archived,s.outcome,d.handoff_at AS "handoffAt",to_char(d.renewal_on,'YYYY-MM-DD') AS "renewalOn" FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE d.id=$1`,
        [deal],
      )
    ).rows[0];
    if (!row) return null;
    const contacts = (
      await tx.query<{ id: number; name: string }>(
        "SELECT id::float8 AS id,name FROM contacts WHERE company_id=$1 AND deleted_at IS NULL ORDER BY name",
        [row.companyId],
      )
    ).rows;
    const stakeholders = (
      await tx.query<{
        id: number;
        contactId: number;
        name: string;
        role: string;
      }>(
        `SELECT ds.id::float8 AS id,ds.contact_id::float8 AS "contactId",c.name,ds.role FROM deal_stakeholders ds JOIN contacts c ON c.id=ds.contact_id WHERE ds.deal_id=$1 AND ds.deleted_at IS NULL`,
        [deal],
      )
    ).rows;
    const tasks = (
      await tx.query<{
        id: number;
        title: string;
        due: string | null;
        assignee: string | null;
        status: string;
      }>(
        "SELECT t.id::float8 AS id,t.title,to_char(t.due_on,'YYYY-MM-DD') AS due,u.name AS assignee,t.status FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.deal_id=$1 AND t.deleted_at IS NULL ORDER BY t.completed_at NULLS FIRST,t.due_on NULLS LAST,t.id",
        [deal],
      )
    ).rows;
    return { ...row, contacts, stakeholders, tasks };
  });
}
export async function lifecycleDeal(
  org: number,
  actor: number,
  deal: number,
  revision: number,
  change: {
    kind: "archive" | "restore" | "reason" | "handoff" | "renewal";
    reason?: string;
    teamId?: number;
    /** `null` clears it. Only meaningful for `renewal`. */
    renewalOn?: string | null;
  },
) {
  if (
    !id(deal) ||
    !id(revision) ||
    !change ||
    !["archive", "restore", "reason", "handoff", "renewal"].includes(
      change.kind,
    ) ||
    (change.kind === "reason" && !text(change.reason, 2000)) ||
    (change.kind === "handoff" && !id(change.teamId)) ||
    (change.kind === "renewal" &&
      change.renewalOn !== null &&
      !day(change.renewalOn))
  )
    return { ok: false as const, error: "Check the deal fields." };
  return withOrg(
    org,
    async (tx) => {
      const row = (
        await tx.query<{
          company_id: string;
          name: string;
          outcome: string;
          handoff_at: Date | null;
        }>(
          `SELECT d.company_id,d.name,s.outcome,d.handoff_at FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE d.id=$1 AND d.revision=$2 FOR UPDATE OF d`,
          [deal, revision],
        )
      ).rows[0];
      if (!row)
        return {
          ok: false as const,
          error: "This deal changed. Reload before continuing.",
        };
      if (change.kind === "handoff") {
        if (row.outcome !== "won" || row.handoff_at)
          return {
            ok: false as const,
            error:
              "Only a won deal without a previous handoff can be handed over.",
          };
        if (
          !(
            await tx.query(
              "SELECT id FROM teams WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
              [change.teamId],
            )
          ).rowCount
        )
          return { ok: false as const, error: "Choose an active team." };
        for (const title of [
          "Confirm scope and acceptance criteria",
          "Schedule customer kickoff",
          "Assign delivery owner and first commitment",
        ])
          await tx.query(
            "INSERT INTO tasks(org_id,company_id,deal_id,team_id,title,created_by) VALUES($1,$2,$3,$4,$5,$6)",
            [
              org,
              row.company_id,
              deal,
              change.teamId,
              `${row.name}: ${title}`.slice(0, 200),
              actor,
            ],
          );
        await tx.query("UPDATE deals SET handoff_at=now() WHERE id=$1", [deal]);
      } else if (change.kind === "renewal") {
        // A renewal is a fact about a contract that exists. An open deal has
        // a close date for that; a lost one has nothing to renew.
        if (row.outcome !== "won")
          return {
            ok: false as const,
            error: "A renewal date belongs to a won deal.",
          };
        await tx.query("UPDATE deals SET renewal_on=$2::date WHERE id=$1", [
          deal,
          change.renewalOn ?? null,
        ]);
      } else if (change.kind === "reason") {
        if (row.outcome !== "lost")
          return {
            ok: false as const,
            error: "Loss reasons belong to lost deals.",
          };
        await tx.query("UPDATE deals SET lost_reason=$2 WHERE id=$1", [
          deal,
          change.reason,
        ]);
      } else
        await tx.query(
          "UPDATE deals SET deleted_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1",
          [deal, change.kind === "archive"],
        );
      await tx.query(
        "INSERT INTO activities(org_id,company_id,deal_id,user_id,kind,subject,body) VALUES($1,$2,$3,$4,'note',$5,$6)",
        [
          org,
          row.company_id,
          deal,
          actor,
          change.kind === "renewal"
            ? change.renewalOn
              ? `Renewal date set to ${change.renewalOn}`
              : "Renewal date cleared"
            : `Deal ${change.kind}`,
          change.kind === "reason" ? change.reason : null,
        ],
      );
      return { ok: true as const };
    },
    actor,
  );
}
export async function stakeholder(
  org: number,
  actor: number,
  deal: number,
  contact: number,
  role: string,
  remove = false,
) {
  if (!id(deal) || !id(contact) || !text(role, 100, true))
    return { ok: false as const, error: "Choose a contact and buying role." };
  return withOrg(
    org,
    async (tx) => {
      if (
        !(
          await tx.query(
            "SELECT d.id FROM deals d JOIN contacts c ON c.company_id=d.company_id WHERE d.id=$1 AND c.id=$2 AND d.deleted_at IS NULL AND c.deleted_at IS NULL FOR SHARE OF d,c",
            [deal, contact],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "Choose an active contact on this account.",
        };
      if (remove)
        await tx.query(
          "UPDATE deal_stakeholders SET deleted_at=now() WHERE deal_id=$1 AND contact_id=$2 AND deleted_at IS NULL",
          [deal, contact],
        );
      else
        await tx.query(
          "INSERT INTO deal_stakeholders(org_id,deal_id,contact_id,role) VALUES($1,$2,$3,$4) ON CONFLICT(deal_id,contact_id) WHERE deleted_at IS NULL DO UPDATE SET role=excluded.role",
          [org, deal, contact, role.trim()],
        );
      return { ok: true as const };
    },
    actor,
  );
}

/**
 * The weekly review, as numbers a meeting can open with.
 *
 * The review page was a table. A table answers "what about this deal?" and a
 * review starts one question earlier: how much of the pipeline is in a state
 * somebody should be asked about. So this counts the open deals by the reasons
 * a manager would raise them, and then the one thing last week's review was
 * supposed to produce — next actions that actually got done.
 *
 * Everything is derived from `deals`, `tasks` and `deal_changes` at read time.
 * Nothing here is stored, for the reason rule 7 gives: a stored count is a
 * second version of the truth that drifts the first time a deal moves.
 *
 * The categories overlap on purpose. A deal with no close date and no next
 * action is counted under both, because it is wrong in both ways and fixing
 * one does not fix the other; the figures are therefore not a partition and
 * must not be summed.
 *
 * "Today" is the workspace's, not the server's — a deal due on the 14th is
 * not overdue at 01:00 UTC for a team that is still on the 13th.
 */
const REVIEW_TODAY =
  "(now() AT TIME ZONE (SELECT timezone FROM organisations LIMIT 1))::date";

export type ReviewSummary = {
  open: number;
  overdueClose: number;
  noCloseDate: number;
  slipped: number;
  noNextAction: number;
  overdueAction: number;
  /** Deal-linked next actions completed in the last seven days. */
  actionsCompleted: number;
  /** Deal-linked next actions that fell due in the last seven days. */
  actionsDue: number;
  /** Open deals whose stage changed in the last seven days. */
  stageMoves: number;
};

export async function reviewSummary(org: number): Promise<ReviewSummary> {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<ReviewSummary>(
          `WITH open AS (
             SELECT d.id, d.expected_close
               FROM deals d
               JOIN companies c ON c.id = d.company_id
               JOIN pipeline_stages s ON s.id = d.stage_id
              WHERE d.deleted_at IS NULL AND c.deleted_at IS NULL AND s.outcome = 'open'
           ), next AS (
             SELECT o.id,
                    (SELECT min(t.due_on) FROM tasks t
                      WHERE t.deal_id = o.id AND t.deleted_at IS NULL AND t.completed_at IS NULL) AS due,
                    EXISTS (SELECT 1 FROM tasks t
                      WHERE t.deal_id = o.id AND t.deleted_at IS NULL AND t.completed_at IS NULL) AS has
               FROM open o
           )
           SELECT
             (SELECT count(*)::int FROM open) AS "open",
             (SELECT count(*)::int FROM open WHERE expected_close < ${REVIEW_TODAY}) AS "overdueClose",
             (SELECT count(*)::int FROM open WHERE expected_close IS NULL) AS "noCloseDate",
             (SELECT count(*)::int FROM open o WHERE EXISTS (
                SELECT 1 FROM deal_changes h
                 WHERE h.deal_id = o.id AND h.new_expected_close > h.old_expected_close)) AS "slipped",
             (SELECT count(*)::int FROM next WHERE NOT has) AS "noNextAction",
             (SELECT count(*)::int FROM next WHERE due < ${REVIEW_TODAY}) AS "overdueAction",
             (SELECT count(*)::int FROM tasks t
               WHERE t.deal_id IS NOT NULL AND t.deleted_at IS NULL
                 AND t.completed_at >= now() - interval '7 days') AS "actionsCompleted",
             (SELECT count(*)::int FROM tasks t
               WHERE t.deal_id IS NOT NULL AND t.deleted_at IS NULL
                 AND t.due_on >= ${REVIEW_TODAY} - 7 AND t.due_on < ${REVIEW_TODAY}) AS "actionsDue",
             (SELECT count(DISTINCT h.deal_id)::int FROM deal_changes h
                JOIN open o ON o.id = h.deal_id
               WHERE h.new_stage_id IS DISTINCT FROM h.old_stage_id
                 AND h.changed_at >= now() - interval '7 days') AS "stageMoves"`,
        )
      ).rows[0]!,
  );
}
