import "server-only";
import { withOrg, type Tx } from "./client";
import { auditRows } from "./audit";
import { insertNotification } from "./notifications";
import {
  validWork,
  validSprint,
  type WorkInput,
  type WorkFilters,
  type SprintInput,
  type TaskStatus,
} from "@/lib/work";

export type WorkTask = WorkInput & {
  id: number;
  revision: number;
  company: string | null;
  team: string | null;
  sprint: string | null;
  assignee: string | null;
  overdue: boolean;
  archived: boolean;
};
export type Sprint = {
  id: number;
  teamId: number;
  team: string;
  name: string;
  goal: string;
  startsOn: string;
  endsOn: string;
  status: "planned" | "active" | "completed";
  revision: number;
  total: number;
  done: number;
};
const TODAY =
  "(now() AT TIME ZONE (SELECT timezone FROM organisations LIMIT 1))::date";
const TASK_SELECT = `SELECT t.id::float8 AS id,t.deal_id::float8 AS "dealId",t.contact_id::float8 AS "contactId",ct.name AS contact,t.revision,t.title,t.description,t.company_id::float8 AS "companyId",c.name AS company,
  t.team_id::float8 AS "teamId",tm.name AS team,t.sprint_id::float8 AS "sprintId",s.name AS sprint,t.assignee_id::float8 AS "assigneeId",u.name AS assignee,
  to_char(t.due_on,'YYYY-MM-DD') AS "dueOn",t.priority,t.status,t.recurrence,(t.deleted_at IS NOT NULL) AS archived,
  coalesce(t.due_on < ${TODAY} AND t.completed_at IS NULL,false) AS overdue
  FROM tasks t LEFT JOIN companies c ON c.id=t.company_id LEFT JOIN contacts ct ON ct.id=t.contact_id LEFT JOIN teams tm ON tm.id=t.team_id LEFT JOIN sprints s ON s.id=t.sprint_id LEFT JOIN users u ON u.id=t.assignee_id`;
export async function workOptions(orgId: number) {
  return withOrg(orgId, async (tx) => {
    const deals = await tx.query<{
      id: number;
      name: string;
      companyId: number;
    }>(
      'SELECT d.id::float8 AS id,d.name,d.company_id::float8 AS "companyId" FROM deals d JOIN companies c ON c.id=d.company_id WHERE d.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY d.name',
    );
    // Capped: the picker is filtered by the chosen account, and a workspace
    // with more people than this finds them through the account anyway.
    const contacts = await tx.query<{
      id: number;
      name: string;
      companyId: number | null;
    }>(
      'SELECT id::float8 AS id,name,company_id::float8 AS "companyId" FROM contacts WHERE deleted_at IS NULL ORDER BY name LIMIT 2000',
    );
    const teams = await tx.query<{ id: number; name: string }>(
      "SELECT id::float8 AS id,name FROM teams WHERE deleted_at IS NULL ORDER BY name",
    );
    const memberships = await tx.query<{ teamId: number; userId: number }>(
      'SELECT team_id::float8 AS "teamId",user_id::float8 AS "userId" FROM team_members WHERE deleted_at IS NULL',
    );
    const sprints =
      await tx.query<Sprint>(`SELECT s.id::float8 AS id,s.team_id::float8 AS "teamId",t.name AS team,s.name,s.goal,to_char(s.starts_on,'YYYY-MM-DD') AS "startsOn",to_char(s.ends_on,'YYYY-MM-DD') AS "endsOn",s.status,s.revision,
      (SELECT count(*)::int FROM tasks WHERE sprint_id=s.id AND deleted_at IS NULL) AS total,
      (SELECT count(*)::int FROM tasks WHERE sprint_id=s.id AND deleted_at IS NULL AND status='done') AS done
      FROM sprints s JOIN teams t ON t.id=s.team_id WHERE s.deleted_at IS NULL ORDER BY s.starts_on DESC,s.id DESC`);
    return {
      deals: deals.rows,
      contacts: contacts.rows,
      teams: teams.rows,
      teamMembers: memberships.rows,
      sprints: sprints.rows,
    };
  });
}
export type WorkOptions = Awaited<ReturnType<typeof workOptions>>;
export async function taskBoard(orgId: number, f: WorkFilters) {
  return withOrg(orgId, async (tx) => {
    const result = await tx.query<{
      tasks: WorkTask[];
      counts: Record<TaskStatus, number>;
      total: number;
      overdue: number;
    }>(
      `WITH matches AS (${TASK_SELECT}
      WHERE (t.deleted_at IS NOT NULL)=$1 AND ($2::bigint IS NULL OR t.team_id=$2)
      AND ($3::bigint IS NULL OR ($3=0 AND t.sprint_id IS NULL) OR t.sprint_id=$3)
      AND ($4::text='all' OR ($4='unassigned' AND t.assignee_id IS NULL) OR t.assignee_id=$5::bigint)
      AND (NOT $6::boolean OR (t.due_on < ${TODAY} AND t.completed_at IS NULL))
      AND ($7='' OR strpos(lower(t.title||' '||t.description),lower($7))>0)),
      ranked AS (SELECT *,row_number() OVER (PARTITION BY status ORDER BY overdue DESC,"dueOn" ASC NULLS LAST,id) AS rank FROM matches),
      totals AS (SELECT status,count(*)::int AS count FROM matches GROUP BY status)
      SELECT coalesce((SELECT jsonb_agg(ranked ORDER BY status,rank) FROM ranked WHERE rank<=100),'[]') AS tasks,
      coalesce((SELECT jsonb_object_agg(status,count) FROM totals),'{}') AS counts,
      (SELECT count(*)::int FROM matches) AS total,(SELECT count(*)::int FROM matches WHERE overdue) AS overdue`,
      [
        f.archived,
        f.team,
        f.sprint,
        typeof f.assignee === "number" ? "assigned" : f.assignee,
        typeof f.assignee === "number" ? f.assignee : null,
        f.overdue,
        f.q,
      ],
    );
    return result.rows[0];
  });
}
export async function workTaskDetail(orgId: number, taskId: number) {
  return withOrg(orgId, async (tx) => {
    const task = (
      await tx.query<WorkTask>(`${TASK_SELECT} WHERE t.id=$1`, [taskId])
    ).rows[0];
    return task
      ? { task, history: await auditRows(tx, "tasks", taskId) }
      : null;
  });
}
async function validReferences(tx: Tx, input: WorkInput) {
  if (input.contactId != null) {
    const contact = (
      await tx.query<{ company_id: string | null }>(
        "SELECT company_id FROM contacts WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
        [input.contactId],
      )
    ).rows[0];
    if (!contact) return "That contact is not available.";
    if (
      input.companyId !== null &&
      contact.company_id !== null &&
      Number(contact.company_id) !== input.companyId
    )
      return "Choose a contact from this account.";
  }
  if (
    input.dealId != null &&
    !(
      await tx.query(
        "SELECT id FROM deals WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR SHARE",
        [input.dealId, input.companyId],
      )
    ).rowCount
  )
    return "Choose an active deal belonging to this account.";

  if (
    input.companyId !== null &&
    !(
      await tx.query(
        "SELECT id FROM companies WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
        [input.companyId],
      )
    ).rowCount
  )
    return "This account is not available.";
  if (
    input.teamId !== null &&
    !(
      await tx.query(
        "SELECT id FROM teams WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
        [input.teamId],
      )
    ).rowCount
  )
    return "This team is not available.";
  if (
    input.sprintId !== null &&
    !(
      await tx.query(
        "SELECT id FROM sprints WHERE id=$1 AND team_id=$2 AND deleted_at IS NULL AND status<>'completed' FOR SHARE",
        [input.sprintId, input.teamId],
      )
    ).rowCount
  )
    return "Choose a planned or active sprint on this team.";
  if (input.assigneeId !== null) {
    if (
      !(
        await tx.query(
          "SELECT m.id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 AND m.deleted_at IS NULL AND u.deleted_at IS NULL FOR SHARE OF m,u",
          [input.assigneeId],
        )
      ).rowCount
    )
      return "Choose a current workspace member.";
    if (
      input.teamId !== null &&
      !(
        await tx.query(
          "SELECT id FROM team_members WHERE team_id=$1 AND user_id=$2 AND deleted_at IS NULL FOR SHARE",
          [input.teamId, input.assigneeId],
        )
      ).rowCount
    )
      return "The assignee must belong to this team.";
  }
  return null;
}
export async function saveWorkTask(
  orgId: number,
  actor: number,
  input: WorkInput,
  existing?: { id: number; revision: number },
) {
  if (!validWork(input))
    return { ok: false as const, error: "Invalid task fields." };
  return withOrg(
    orgId,
    async (tx) => {
      // Serialize sprint completion against task assignment and status changes.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `work:${orgId}`,
      ]);
      const current = existing
        ? (
            await tx.query<{
              id: string;
              status: string;
              assignee_id: string | null;
            }>(
              "SELECT id,status,assignee_id FROM tasks WHERE id=$1 AND revision=$2 AND deleted_at IS NULL AND (sprint_id IS NULL OR EXISTS(SELECT 1 FROM sprints WHERE id=tasks.sprint_id AND status<>'completed')) FOR UPDATE",
              [existing.id, existing.revision],
            )
          ).rows[0]
        : null;
      if (existing && !current)
        return {
          ok: false as const,
          error: "This task changed or was archived. Reload before editing.",
        };
      const error = await validReferences(tx, input);
      if (error) return { ok: false as const, error };
      const values = [
        input.title.trim(),
        input.description,
        input.companyId,
        input.teamId,
        input.sprintId,
        input.assigneeId,
        input.dueOn,
        input.priority,
        input.status,
        input.dealId ?? null,
        // Null means "the caller did not say": an edit keeps the task's
        // recurrence and a new task does not repeat. The bulk editor and the
        // API both save tasks without knowing this field exists, and neither
        // should silently switch a weekly commitment off.
        input.recurrence ?? null,
        input.contactId !== undefined,
        input.contactId ?? null,
      ];
      const result = existing
        ? await tx.query<{ id: string }>(
            `UPDATE tasks SET title=$1,description=$2,company_id=$3,team_id=$4,sprint_id=$5,assignee_id=$6,due_on=$7::date,priority=$8,status=$9,deal_id=$10,recurrence=coalesce($11,recurrence),contact_id=CASE WHEN $12::boolean THEN $13::bigint ELSE contact_id END WHERE id=$14 RETURNING id`,
            [...values, existing.id],
          )
        : await tx.query<{ id: string }>(
            `INSERT INTO tasks(title,description,company_id,team_id,sprint_id,assignee_id,due_on,priority,status,deal_id,recurrence,contact_id,org_id,created_by) VALUES($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10,coalesce($11,'none'),CASE WHEN $12::boolean THEN $13::bigint END,$14,$15) RETURNING id`,
            [...values, orgId, actor],
          );
      if (
        input.assigneeId !== null &&
        input.assigneeId !== actor &&
        Number(current?.assignee_id) !== input.assigneeId
      )
        await insertNotification(tx, orgId, {
          kind: "update",
          actorId: actor,
          userId: input.assigneeId,
          companyId: input.companyId,
          message: `assigned you a task: ${input.title}`,
        });
      if (
        input.status === "done" &&
        current?.status !== "done" &&
        input.companyId !== null
      )
        await tx.query(
          "INSERT INTO activities(org_id,company_id,user_id,kind,subject) VALUES($1,$2,$3,'task',$4)",
          [
            orgId,
            input.companyId,
            actor,
            `Completed: ${input.title}`.slice(0, 200),
          ],
        );
      return { ok: true as const, id: Number(result.rows[0].id) };
    },
    actor,
  );
}
export async function archiveWorkTask(
  orgId: number,
  actor: number,
  taskId: number,
  revision: number,
  archived: boolean,
) {
  return withOrg(
    orgId,
    async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `work:${orgId}`,
      ]);
      // Restoring a task into a completed sprint would change its final scope.
      const result = await tx.query(
        `UPDATE tasks SET deleted_at=CASE WHEN $3 THEN now() ELSE NULL END
      WHERE id=$1 AND revision=$2 AND (deleted_at IS NOT NULL)<>$3
      AND (sprint_id IS NULL OR EXISTS(SELECT 1 FROM sprints s WHERE s.id=tasks.sprint_id AND s.status<>'completed' AND s.deleted_at IS NULL))`,
        [taskId, revision, archived],
      );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error:
              "Task changed, or its sprint is completed. Reload before retrying.",
          };
    },
    actor,
  );
}
export async function saveSprint(
  orgId: number,
  actor: number,
  input: SprintInput,
  existing?: { id: number; revision: number },
) {
  if (!validSprint(input))
    return {
      ok: false as const,
      error: "Check the sprint name and date range.",
    };
  return withOrg(
    orgId,
    async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `work:${orgId}`,
      ]);
      if (
        !(
          await tx.query(
            "SELECT id FROM teams WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
            [input.teamId],
          )
        ).rowCount
      )
        return { ok: false as const, error: "This team is not available." };
      const result = existing
        ? await tx.query<{ id: string }>(
            `UPDATE sprints SET name=$1,goal=$2,starts_on=$3::date,ends_on=$4::date WHERE id=$5 AND revision=$6 AND team_id=$7 AND status<>'completed' AND deleted_at IS NULL RETURNING id`,
            [
              input.name.trim(),
              input.goal,
              input.startsOn,
              input.endsOn,
              existing.id,
              existing.revision,
              input.teamId,
            ],
          )
        : await tx.query<{ id: string }>(
            "INSERT INTO sprints(org_id,team_id,name,goal,starts_on,ends_on) VALUES($1,$2,$3,$4,$5::date,$6::date) RETURNING id",
            [
              orgId,
              input.teamId,
              input.name.trim(),
              input.goal,
              input.startsOn,
              input.endsOn,
            ],
          );
      return result.rows[0]
        ? { ok: true as const, id: Number(result.rows[0].id) }
        : {
            ok: false as const,
            error: "Sprint changed or is completed. Reload before editing.",
          };
    },
    actor,
  );
}
export async function transitionSprint(
  orgId: number,
  actor: number,
  sprintId: number,
  revision: number,
  status: "active" | "completed",
) {
  return withOrg(
    orgId,
    async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `work:${orgId}`,
      ]);
      const sprint = (
        await tx.query<{ team_id: string; status: string }>(
          "SELECT team_id,status FROM sprints WHERE id=$1 AND revision=$2 AND deleted_at IS NULL FOR UPDATE",
          [sprintId, revision],
        )
      ).rows[0];
      if (
        !sprint ||
        sprint.status !== (status === "active" ? "planned" : "active")
      )
        return {
          ok: false as const,
          error: "Sprint changed or this transition is not available.",
        };
      if (
        !(
          await tx.query(
            "SELECT id FROM teams WHERE id=$1 AND deleted_at IS NULL",
            [sprint.team_id],
          )
        ).rowCount
      )
        return { ok: false as const, error: "The team was archived." };
      if (
        status === "active" &&
        (
          await tx.query(
            "SELECT 1 FROM sprints WHERE team_id=$1 AND status='active' AND deleted_at IS NULL",
            [sprint.team_id],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "Finish the team’s current active sprint first.",
        };
      if (
        status === "completed" &&
        (
          await tx.query(
            "SELECT 1 FROM tasks WHERE sprint_id=$1 AND status<>'done' AND deleted_at IS NULL",
            [sprintId],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error:
            "Complete unfinished tasks or move them to the backlog before completing this sprint.",
        };
      await tx.query("UPDATE sprints SET status=$1 WHERE id=$2", [
        status,
        sprintId,
      ]);
      return { ok: true as const };
    },
    actor,
  );
}
export async function sprintHistory(orgId: number, sprintId: number) {
  return withOrg(orgId, async (tx) => {
    const found = await tx.query(
      "SELECT id FROM sprints WHERE id=$1 AND deleted_at IS NULL",
      [sprintId],
    );
    if (!found.rowCount) return null;
    // Include removals as well as additions; filtering only the after-image
    // would make a task moved out of a sprint vanish from its scope history.
    return (
      await tx.query<import("./audit").AuditEvent>(
        `SELECT * FROM audit_events WHERE
      (entity_type='sprints' AND entity_id=$1::bigint) OR (entity_type='tasks' AND (before_data->>'sprint_id'=$1::text OR after_data->>'sprint_id'=$1::text)) ORDER BY id DESC LIMIT 100`,
        [sprintId],
      )
    ).rows;
  });
}
export async function remindMyDueTasks(orgId: number, userId: number) {
  return withOrg(
    orgId,
    async (tx) => {
      // Run when the member opens their work board. No mail or external job is
      // implied: receipts make concurrent visits produce one in-app reminder.
      const due = await tx.query<{
        id: string;
        title: string;
        due_on: string;
        company_id: string | null;
      }>(
        `SELECT id,title,to_char(due_on,'YYYY-MM-DD') AS due_on,company_id FROM tasks t
      WHERE assignee_id=$1 AND deleted_at IS NULL AND completed_at IS NULL AND due_on<=${TODAY} AND NOT EXISTS(SELECT 1 FROM task_reminders r WHERE r.task_id=t.id AND r.user_id=t.assignee_id AND r.due_on=t.due_on) ORDER BY due_on,id LIMIT 100`,
        [userId],
      );
      let sent = 0;
      for (const task of due.rows) {
        const receipt = await tx.query(
          "INSERT INTO task_reminders(org_id,task_id,user_id,due_on) VALUES($1,$2,$3,$4::date) ON CONFLICT DO NOTHING RETURNING task_id",
          [orgId, task.id, userId, task.due_on],
        );
        if (receipt.rowCount) {
          await insertNotification(tx, orgId, {
            kind: "alert",
            userId,
            companyId: task.company_id ? Number(task.company_id) : null,
            message: `Task due ${task.due_on}: ${task.title}`,
          });
          sent++;
        }
      }
      return sent;
    },
    userId,
  );
}
