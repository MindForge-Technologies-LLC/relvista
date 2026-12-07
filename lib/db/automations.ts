import "server-only";
import { withOrg, type Tx } from "./client";
import { billingWriteError } from "./billing";
import { insertNotification } from "./notifications";
import { deliveryConfigured, emailParts, enqueueDelivery } from "./delivery";
import { renderEmail } from "@/lib/email/layout";

/**
 * Automations — "when this happens, make sure somebody does that" — from the
 * Twenty comparison. Migration 0057 explains the shape: one trigger and one
 * action per rule, evaluated from the audit log by the scheduler sweep, at
 * most once per event.
 */

import {
  ACTIONS,
  RECIPIENTS,
  TRIGGERS,
  type ActionType,
  type Automation,
  type Recipient,
  type TriggerType,
} from "@/lib/automation-labels";
export { ACTIONS, RECIPIENTS, TRIGGERS };
export type { ActionType, Automation, Recipient, TriggerType };

export type AutomationInput = {
  name: unknown;
  triggerType: unknown;
  triggerStageId: unknown;
  actionType: unknown;
  recipient: unknown;
  recipientUserId: unknown;
  taskTitle: unknown;
  taskDueDays: unknown;
  message: unknown;
};

const ENTITY: Record<TriggerType, string> = {
  deal_stage_entered: "deals",
  deal_created: "deals",
  company_created: "companies",
  lead_created: "leads",
  task_completed: "tasks",
};

type Clean = {
  name: string;
  triggerType: TriggerType;
  triggerStageId: number | null;
  actionType: ActionType;
  recipient: Recipient;
  recipientUserId: number | null;
  taskTitle: string | null;
  taskDueDays: number | null;
  message: string | null;
};

const positive = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

export function cleanAutomation(input: AutomationInput): Clean | string {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 100)
    return "Give the automation a name of up to 100 characters.";
  if (typeof input.triggerType !== "string" || !(input.triggerType in TRIGGERS))
    return "Choose what starts it.";
  if (typeof input.actionType !== "string" || !(input.actionType in ACTIONS))
    return "Choose what it does.";
  const triggerType = input.triggerType as TriggerType;
  const actionType = input.actionType as ActionType;
  const recipient =
    typeof input.recipient === "string" && input.recipient in RECIPIENTS
      ? (input.recipient as Recipient)
      : "record_owner";
  const triggerStageId =
    triggerType === "deal_stage_entered"
      ? positive(input.triggerStageId)
      : null;
  if (triggerType === "deal_stage_entered" && !triggerStageId)
    return "Choose the stage.";
  const recipientUserId =
    recipient === "specific_user" ? positive(input.recipientUserId) : null;
  if (recipient === "specific_user" && !recipientUserId)
    return "Choose who it is for.";
  let taskTitle: string | null = null;
  let taskDueDays: number | null = null;
  let message: string | null = null;
  if (actionType === "create_task") {
    taskTitle =
      typeof input.taskTitle === "string" ? input.taskTitle.trim() : "";
    if (!taskTitle || taskTitle.length > 200)
      return "Give the task a title of up to 200 characters.";
    const days = Number(input.taskDueDays ?? 0);
    if (!Number.isInteger(days) || days < 0 || days > 365)
      return "Due in 0 to 365 days.";
    taskDueDays = days;
  } else {
    message = typeof input.message === "string" ? input.message.trim() : "";
    if (!message || message.length > 500)
      return "Write a message of up to 500 characters.";
  }
  return {
    name,
    triggerType,
    triggerStageId,
    actionType,
    recipient,
    recipientUserId,
    taskTitle,
    taskDueDays,
    message,
  };
}

export async function listAutomations(org: number): Promise<Automation[]> {
  return withOrg(org, async (tx) =>
    (
      await tx.query<{
        id: string;
        name: string;
        enabled: boolean;
        trigger_type: TriggerType;
        trigger_stage_id: string | null;
        stage_name: string | null;
        action_type: ActionType;
        recipient: Recipient;
        recipient_user_id: string | null;
        task_title: string | null;
        task_due_days: number | null;
        message: string | null;
        revision: number;
        runs: number;
        last_run_at: string | null;
      }>(
        `SELECT a.*, s.name AS stage_name,
                (SELECT count(*)::int FROM automation_runs r WHERE r.automation_id = a.id AND r.outcome = 'done') AS runs,
                (SELECT max(created_at)::text FROM automation_runs r WHERE r.automation_id = a.id) AS last_run_at
           FROM automations a LEFT JOIN pipeline_stages s ON s.id = a.trigger_stage_id
          WHERE a.deleted_at IS NULL ORDER BY a.id`,
      )
    ).rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      enabled: r.enabled,
      triggerType: r.trigger_type,
      triggerStageId:
        r.trigger_stage_id === null ? null : Number(r.trigger_stage_id),
      triggerStageName: r.stage_name,
      actionType: r.action_type,
      recipient: r.recipient,
      recipientUserId:
        r.recipient_user_id === null ? null : Number(r.recipient_user_id),
      taskTitle: r.task_title,
      taskDueDays: r.task_due_days,
      message: r.message,
      revision: r.revision,
      runs: r.runs,
      lastRunAt: r.last_run_at,
    })),
  );
}

type Role = "owner" | "admin" | "member" | "viewer";

async function gate(org: number, role: Role) {
  if (role !== "owner" && role !== "admin")
    return "Only owners and admins can manage automations.";
  return billingWriteError(org);
}

export async function createAutomation(
  org: number,
  actor: number,
  role: Role,
  input: AutomationInput,
) {
  const refused = await gate(org, role);
  if (refused) return { ok: false as const, error: refused };
  const a = cleanAutomation(input);
  if (typeof a === "string") return { ok: false as const, error: a };
  return withOrg(
    org,
    async (tx) => {
      if (
        a.triggerStageId &&
        !(
          await tx.query(
            "SELECT 1 FROM pipeline_stages WHERE id = $1 AND deleted_at IS NULL",
            [a.triggerStageId],
          )
        ).rowCount
      )
        return { ok: false as const, error: "That stage is unavailable." };
      if (
        a.recipientUserId &&
        !(
          await tx.query(
            "SELECT 1 FROM memberships WHERE user_id = $1 AND deleted_at IS NULL",
            [a.recipientUserId],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "That person is not in this workspace.",
        };
      // Starts from now: a new rule does not act on last month's changes.
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO automations (org_id, name, trigger_type, trigger_stage_id, action_type, recipient,
                                  recipient_user_id, task_title, task_due_days, message, cursor, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(SELECT coalesce(max(id),0) FROM audit_events),$11)
         RETURNING id`,
        [
          org,
          a.name,
          a.triggerType,
          a.triggerStageId,
          a.actionType,
          a.recipient,
          a.recipientUserId,
          a.taskTitle,
          a.taskDueDays,
          a.message,
          actor,
        ],
      );
      return { ok: true as const, id: Number(rows[0]!.id) };
    },
    actor,
  );
}

export async function changeAutomation(
  org: number,
  actor: number,
  role: Role,
  id: number,
  revision: number,
  change: "enable" | "disable" | "archive",
) {
  const refused = await gate(org, role);
  if (refused) return { ok: false as const, error: refused };
  return withOrg(
    org,
    async (tx) => {
      const sql =
        change === "archive"
          ? "UPDATE automations SET deleted_at = now(), updated_at = now() WHERE id = $1 AND revision = $2 AND deleted_at IS NULL"
          : // Re-enabling moves the cursor to now: a rule that was off does
            // not catch up on everything that happened while it was off.
            `UPDATE automations SET enabled = $3, updated_at = now(),
                    cursor = CASE WHEN $3 AND NOT enabled THEN (SELECT coalesce(max(id),0) FROM audit_events) ELSE cursor END
              WHERE id = $1 AND revision = $2 AND deleted_at IS NULL`;
      const r = await tx.query(
        sql,
        change === "archive"
          ? [id, revision]
          : [id, revision, change === "enable"],
      );
      return r.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error: "This automation changed. Reload and try again.",
          };
    },
    actor,
  );
}

/* ---------------------------------------------------------------------------
 * The runner
 * ------------------------------------------------------------------------ */

type Event = {
  id: string;
  entity_id: string;
  operation: string;
  actor_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown>;
};

/** Does this audit event fire this rule? Pure, so it is tested on its own. */
export function matches(
  a: Pick<Automation, "triggerType" | "triggerStageId">,
  e: Pick<Event, "operation" | "before_data" | "after_data">,
): boolean {
  const after = e.after_data ?? {};
  const before = e.before_data ?? {};
  switch (a.triggerType) {
    case "deal_created":
    case "company_created":
    case "lead_created":
      return e.operation === "created";
    case "deal_stage_entered":
      return (
        String(after.stage_id) === String(a.triggerStageId) &&
        (e.operation === "created" ||
          (e.operation === "updated" &&
            String(before.stage_id) !== String(after.stage_id)))
      );
    case "task_completed":
      return (
        e.operation === "updated" &&
        before.completed_at == null &&
        after.completed_at != null
      );
  }
}

/** `{{name}}` in a title or message becomes the record's name. */
export function fill(template: string, name: string) {
  return template.replace(/\{\{\s*name\s*\}\}/g, name).slice(0, 500);
}

async function recordName(
  tx: Tx,
  entity: string,
  id: string,
): Promise<{ name: string; companyId: number | null; dealId: number | null }> {
  if (entity === "deals") {
    const r = (
      await tx.query<{ name: string; company_id: string }>(
        "SELECT name, company_id FROM deals WHERE id = $1",
        [id],
      )
    ).rows[0];
    return {
      name: r?.name ?? "deal",
      companyId: r ? Number(r.company_id) : null,
      dealId: r ? Number(id) : null,
    };
  }
  if (entity === "companies") {
    const r = (
      await tx.query<{ name: string }>(
        "SELECT name FROM companies WHERE id = $1",
        [id],
      )
    ).rows[0];
    return {
      name: r?.name ?? "account",
      companyId: r ? Number(id) : null,
      dealId: null,
    };
  }
  if (entity === "leads") {
    const r = (
      await tx.query<{ name: string }>("SELECT name FROM leads WHERE id = $1", [
        id,
      ])
    ).rows[0];
    return { name: r?.name ?? "lead", companyId: null, dealId: null };
  }
  const r = (
    await tx.query<{ title: string; company_id: string | null }>(
      "SELECT title, company_id FROM tasks WHERE id = $1",
      [id],
    )
  ).rows[0];
  return {
    name: r?.title ?? "task",
    companyId: r?.company_id ? Number(r.company_id) : null,
    dealId: null,
  };
}

/**
 * Evaluate new audit events for every enabled automation in one workspace.
 * Called from the scheduler sweep. Returns how many actions it took.
 */
export async function runAutomations(
  org: number,
  batch = 200,
): Promise<number> {
  // A read-only workspace runs no automations: every action writes.
  if (await billingWriteError(org)) return 0;
  return withOrg(org, async (tx) => {
    const rules = (
      await tx.query<{
        id: string;
        trigger_type: TriggerType;
        trigger_stage_id: string | null;
        action_type: ActionType;
        recipient: Recipient;
        recipient_user_id: string | null;
        task_title: string | null;
        task_due_days: number | null;
        message: string | null;
        cursor: string;
        created_by: string;
        name: string;
      }>(
        "SELECT * FROM automations WHERE enabled AND deleted_at IS NULL ORDER BY id FOR UPDATE SKIP LOCKED",
      )
    ).rows;
    let acted = 0;
    for (const rule of rules) {
      const entity = ENTITY[rule.trigger_type];
      const events = (
        await tx.query<Event>(
          `SELECT id, entity_id, operation, actor_id, before_data, after_data
             FROM audit_events WHERE id > $1 AND entity_type = $2 ORDER BY id LIMIT $3`,
          [rule.cursor, entity, batch],
        )
      ).rows;
      // Advance past everything scanned, matching or not, so the next sweep
      // starts where this one stopped.
      const last = await tx.query<{ id: string }>(
        "SELECT coalesce(max(id), $1::bigint)::text AS id FROM (SELECT id FROM audit_events WHERE id > $1 ORDER BY id LIMIT $2) x",
        [rule.cursor, batch],
      );
      for (const event of events) {
        if (
          !matches(
            {
              triggerType: rule.trigger_type,
              triggerStageId:
                rule.trigger_stage_id === null
                  ? null
                  : Number(rule.trigger_stage_id),
            },
            event,
          )
        )
          continue;
        const after = event.after_data ?? {};
        const ownerKey = entity === "tasks" ? "assignee_id" : "owner_id";
        const target =
          rule.recipient === "specific_user"
            ? rule.recipient_user_id
            : rule.recipient === "actor"
              ? event.actor_id
              : ((after[ownerKey] as string | null | undefined) ?? null);
        const claim = await tx.query(
          `INSERT INTO automation_runs (org_id, automation_id, event_id, outcome, detail)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (automation_id, event_id) DO NOTHING RETURNING id`,
          [
            org,
            rule.id,
            event.id,
            target || rule.action_type === "create_task" ? "done" : "skipped",
            target || rule.action_type === "create_task"
              ? ""
              : "No one to send it to: the record has no owner.",
          ],
        );
        if (!claim.rowCount) continue;
        if (!target && rule.action_type !== "create_task") continue;
        // A recipient who has left the workspace gets nothing.
        const member = target
          ? (
              await tx.query<{ email: string }>(
                "SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.user_id = $1 AND m.deleted_at IS NULL AND u.deleted_at IS NULL",
                [target],
              )
            ).rows[0]
          : undefined;
        const record = await recordName(tx, entity, event.entity_id);
        if (rule.action_type === "create_task") {
          await tx.query(
            `INSERT INTO tasks (org_id, title, description, company_id, deal_id, assignee_id, due_on, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, current_date + $7::int, $8)`,
            [
              org,
              fill(rule.task_title!, record.name).slice(0, 200),
              `Created by the automation "${rule.name}".`,
              record.companyId,
              record.dealId,
              member ? target : null,
              rule.task_due_days ?? 0,
              rule.created_by,
            ],
          );
        } else if (member && rule.action_type === "notify") {
          await insertNotification(tx, org, {
            kind: "update",
            userId: Number(target),
            companyId: record.companyId,
            message: fill(rule.message!, record.name),
          });
        } else if (
          member &&
          rule.action_type === "email" &&
          deliveryConfigured()
        ) {
          await enqueueDelivery(tx, org, {
            kind: "automation",
            key: `automation:${rule.id}:${event.id}`,
            userId: Number(target),
            recipient: member.email,
            subject: fill(rule.name, record.name).slice(0, 150),
            ...emailParts(
              renderEmail({
                preheader: fill(rule.message!, record.name).slice(0, 90),
                heading: fill(rule.name, record.name).slice(0, 150),
                paragraphs: [fill(rule.message!, record.name)],
                ...(entity === "deals" || entity === "tasks"
                  ? {
                      cta: {
                        label: entity === "deals" ? "Open the deal" : "Open the task",
                        url: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/${entity}/${event.entity_id}`,
                      },
                    }
                  : {}),
                footnote: `Sent by the automation "${rule.name}" in your Relvista workspace.`,
              }),
            ),
          });
        }
        acted++;
      }
      await tx.query("UPDATE automations SET cursor = $2 WHERE id = $1", [
        rule.id,
        last.rows[0]!.id,
      ]);
    }
    return acted;
  });
}

/** Every live stage with its pipeline, for the "enters a stage" picker. */
export async function automationStages(org: number) {
  return withOrg(org, async (tx) =>
    (
      await tx.query<{ id: string; name: string; pipeline: string }>(
        `SELECT s.id, s.name, p.name AS pipeline
           FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
          WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL
          ORDER BY p.id, s.position`,
      )
    ).rows.map((r) => ({
      id: Number(r.id),
      label: `${r.pipeline} → ${r.name}`,
    })),
  );
}

/** The latest runs, for the settings page. */
export async function recentAutomationRuns(org: number, limit = 20) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{
          id: string;
          automation: string;
          outcome: string;
          detail: string;
          at: string;
          entity_type: string;
          entity_id: string;
        }>(
          `SELECT r.id, a.name AS automation, r.outcome, r.detail, r.created_at::text AS at,
                e.entity_type, e.entity_id
           FROM automation_runs r
           JOIN automations a ON a.id = r.automation_id
           JOIN audit_events e ON e.id = r.event_id
          ORDER BY r.id DESC LIMIT $1`,
          [limit],
        )
      ).rows,
  );
}
