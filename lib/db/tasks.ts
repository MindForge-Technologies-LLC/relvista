import "server-only";
import { withOrg } from "./client";
import { insertNotification } from "./notifications";

/**
 * Tasks on an account.
 *
 * The panel has been showing a task count since the detail panel was built,
 * with nowhere to create, read, finish or assign one. This is the other half.
 *
 * ## Completing writes an activity
 *
 * A task is mutable and an activity is not, which is why they are separate
 * tables (see `0017_tasks.sql`). But finishing work *is* something that
 * happened, so it is logged — the account's history shows "Completed: send
 * the security questionnaire" beside the calls and the notes, and the log
 * keeps its property of never being edited.
 *
 * Reopening logs nothing. It is a correction to a mistake rather than an
 * event, and a history that records both would read as two pieces of work.
 */

export type Task = {
  id: number;
  title: string;
  dueOn: string | null;
  assigneeId: number | null;
  assigneeName: string | null;
  assigneeAvatar: string | null;
  completedAt: Date | null;
  completedByName: string | null;
  createdAt: Date;
};

type DbTask = {
  id: string;
  title: string;
  due_on: string | Date | null;
  assignee_id: string | null;
  assignee_name: string | null;
  assignee_avatar: string | null;
  completed_at: Date | null;
  completed_by_name: string | null;
  created_at: Date;
};

/**
 * A `date` column to the plain day it means.
 *
 * `pg` hands back a `date` as a JS Date at *local* midnight, so
 * `toISOString()` is wrong by a day for anybody east of UTC: local midnight
 * on the 15th is 22:00 on the 14th in UTC, and a task due Thursday renders
 * as Wednesday. Reading the local components is what keeps "due Thursday"
 * meaning the same day everywhere — which is the entire reason the column
 * is a date and not a timestamp.
 */
function isoDay(value: string | Date | null): string | null {
  if (value === null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${value.getFullYear()}-${month}-${day}`;
}

function toTask(row: DbTask): Task {
  return {
    id: Number(row.id),
    title: row.title,
    dueOn: isoDay(row.due_on),
    assigneeId: row.assignee_id === null ? null : Number(row.assignee_id),
    assigneeName: row.assignee_name,
    assigneeAvatar: row.assignee_avatar,
    completedAt: row.completed_at,
    completedByName: row.completed_by_name,
    createdAt: row.created_at,
  };
}

const SELECT_TASK = `
  SELECT t.id, t.title, t.due_on, t.assignee_id,
         a.name AS assignee_name, a.avatar_url AS assignee_avatar,
         t.completed_at, c.name AS completed_by_name, t.created_at
    FROM tasks t
    LEFT JOIN users a ON a.id = t.assignee_id
    LEFT JOIN users c ON c.id = t.completed_by`;

/** More than any account carries at once, and it bounds the panel. */
export const TASKS_SHOWN = 50;

/**
 * One account's tasks.
 *
 * Open first, then by due date with undated last, then newest. A done task
 * stays visible — crossing something out is most of the reward, and a list
 * that empties itself as you work gives no sense of what you did.
 */
export async function listCompanyTasks(
  orgId: number,
  companyId: number,
): Promise<Task[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbTask>(
      `${SELECT_TASK}
        WHERE t.company_id = $1::bigint AND t.deleted_at IS NULL
        ORDER BY (t.completed_at IS NOT NULL),
                 t.due_on ASC NULLS LAST,
                 t.created_at DESC
        LIMIT $2::int`,
      [companyId, TASKS_SHOWN],
    );
    return rows.map(toTask);
  });
}

export type NewTask = {
  companyId: number;
  title: string;
  dueOn: string | null;
  assigneeId: number | null;
};

export type TaskResult =
  | { ok: true; task: Task }
  | { ok: false; reason: "not-found" };

export async function createTask(
  orgId: number,
  userId: number,
  input: NewTask,
): Promise<TaskResult> {
  return withOrg(
    orgId,
    async (tx) => {
      /*
       * The company is checked rather than left to the foreign key: the key
       * does not consult a policy, so without this a crafted request could
       * hang a task off another tenant's account id and the insert would
       * succeed.
       */
      const visible = await tx.query(
        `SELECT 1 FROM companies
          WHERE id = $1::bigint AND deleted_at IS NULL`,
        [input.companyId],
      );
      if (visible.rows.length === 0) {
        return { ok: false, reason: "not-found" } as const;
      }

      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO tasks (org_id, company_id, title, due_on, assignee_id, created_by)
         VALUES ($1::bigint, $2::bigint, $3::text, $4::date, $5::bigint, $6::bigint)
         RETURNING id`,
        [
          orgId,
          input.companyId,
          input.title,
          input.dueOn,
          input.assigneeId,
          userId,
        ],
      );
      const taskId = Number(rows[0]!.id);

      // Being given work is news; giving it to yourself is not.
      if (input.assigneeId !== null && input.assigneeId !== userId) {
        await insertNotification(tx, orgId, {
          kind: "update",
          userId: input.assigneeId,
          actorId: userId,
          companyId: input.companyId,
          message: `assigned you a task: ${input.title}`,
        });
      }

      const created = await tx.query<DbTask>(
        `${SELECT_TASK} WHERE t.id = $1::bigint`,
        [taskId],
      );
      return { ok: true, task: toTask(created.rows[0]!) } as const;
    },
    userId,
  );
}

/**
 * Marking one done, or putting it back.
 *
 * Idempotent in both directions: the WHERE clause asks for the state to
 * actually be changing, so two clicks do not move `completed_at` and do not
 * log the work twice.
 */
export async function setTaskDone(
  orgId: number,
  userId: number,
  taskId: number,
  done: boolean,
): Promise<TaskResult> {
  return withOrg(
    orgId,
    async (tx) => {
      // Use the same lock as sprint completion so the account panel cannot reopen a finished cycle.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `work:${orgId}`,
      ]);
      const { rows } = await tx.query<{
        id: string;
        title: string;
        company_id: string | null;
      }>(
        done
          ? `UPDATE tasks
                SET completed_at = now(), completed_by = $2::bigint, updated_at = now()
              WHERE id = $1::bigint AND deleted_at IS NULL
                AND (sprint_id IS NULL OR EXISTS(SELECT 1 FROM sprints WHERE id=tasks.sprint_id AND status<>'completed')) AND completed_at IS NULL
              RETURNING id, title, company_id`
          : `UPDATE tasks
                SET completed_at = NULL, completed_by = NULL, updated_at = now()
              WHERE id = $1::bigint AND deleted_at IS NULL
                AND (sprint_id IS NULL OR EXISTS(SELECT 1 FROM sprints WHERE id=tasks.sprint_id AND status<>'completed')) AND completed_at IS NOT NULL
              RETURNING id, title, company_id`,
        /*
         * Per branch: reopening clears both columns with literals and takes
         * no second parameter, and passing one anyway is a bind error
         * rather than a harmless extra.
         */
        done ? [taskId, userId] : [taskId],
      );

      const row = rows[0];
      if (!row) return { ok: false, reason: "not-found" } as const;

      if (done && row.company_id !== null) {
        /*
         * Finishing work is something that happened, so it goes in the log
         * the account already keeps. Reopening does not: it corrects a
         * mistake, and recording both would read as two pieces of work.
         */
        await tx.query(
          `INSERT INTO activities (org_id, company_id, user_id, kind, subject)
           VALUES ($1, $2, $3, 'task', $4)`,
          [
            orgId,
            Number(row.company_id),
            userId,
            `Completed: ${row.title}`.slice(0, 200),
          ],
        );
      }

      const after = await tx.query<DbTask>(
        `${SELECT_TASK} WHERE t.id = $1::bigint`,
        [taskId],
      );
      return { ok: true, task: toTask(after.rows[0]!) } as const;
    },
    userId,
  );
}

/** Removal is a soft delete: `crm_app` has no DELETE on this table. */
export async function removeTask(
  orgId: number,
  userId: number,
  taskId: number,
): Promise<{ ok: boolean }> {
  return withOrg(
    orgId,
    async (tx) => {
      // Use the same lock as sprint completion so the account panel cannot reopen a finished cycle.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `work:${orgId}`,
      ]);
      const { rows } = await tx.query(
        `UPDATE tasks SET deleted_at = now(), updated_at = now()
          WHERE id = $1::bigint AND deleted_at IS NULL
                AND (sprint_id IS NULL OR EXISTS(SELECT 1 FROM sprints WHERE id=tasks.sprint_id AND status<>'completed'))
          RETURNING id`,
        [taskId],
      );
      return { ok: rows.length > 0 };
    },
    userId,
  );
}
