import "server-only";
import { sequenceReplyDomain } from "./sequence-replies";
import { withOrg, type Tx } from "./client";
import { seal, unseal } from "@/lib/secrets";
import { billingWriteError } from "./billing";
import { insertNotification } from "./notifications";
import { packEmail, renderEmail, unpackEmail } from "@/lib/email/layout";
export function deliveryConfigured() {
  return !!(
    process.env.RESEND_API_KEY &&
    process.env.EMAIL_FROM &&
    process.env.CRM_ENCRYPTION_KEY &&
    process.env.NEXT_PUBLIC_SITE_URL
  );
}
export async function enqueueDelivery(
  tx: Tx,
  org: number,
  input: {
    kind:
      | "invitation"
      | "task"
      | "digest"
      | "report"
      | "sequence"
      | "billing"
      | "automation";
    enrollmentId?: number;
    reportScheduleId?: number;
    key: string;
    recipient: string;
    subject: string;
    /** Plain text. When `html` is given this is its text twin. */
    body: string;
    /** Branded HTML from lib/email/layout.ts; omitted for sequences. */
    html?: string;
    userId?: number;
    invitationId?: number;
    taskId?: number;
  },
) {
  await tx.query(
    `INSERT INTO delivery_outbox(org_id,user_id,invitation_id,task_id,kind,dedupe_key,recipient,subject,payload,report_schedule_id,enrollment_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(org_id,dedupe_key) DO NOTHING`,
    [
      org,
      input.userId ?? null,
      input.invitationId ?? null,
      input.taskId ?? null,
      input.kind,
      input.key,
      input.recipient,
      input.subject,
      await seal(packEmail(input.body, input.html), `delivery:${org}`),
      input.reportScheduleId ?? null,
      input.enrollmentId ?? null,
    ],
  );
}
export async function scheduleWorkspaceDeliveries(org: number) {
  return withOrg(org, async (tx) => {
    const due = (
      await tx.query<{
        id: number;
        assignee: number;
        email: string;
        title: string;
        due: string;
        company: string | null;
        email_enabled: boolean;
      }>(
        `SELECT t.id::float8 AS id,t.assignee_id::float8 AS assignee,u.email,t.title,to_char(t.due_on,'YYYY-MM-DD') AS due,t.company_id AS company,coalesce(p.email_enabled,true) AS email_enabled FROM tasks t JOIN memberships m ON m.user_id=t.assignee_id AND m.deleted_at IS NULL JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL LEFT JOIN delivery_preferences p ON p.user_id=u.id WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND t.due_on<=(now() AT TIME ZONE(SELECT timezone FROM organisations LIMIT 1))::date ORDER BY t.due_on,t.id`,
      )
    ).rows;
    for (const task of due) {
      const receipt = await tx.query(
        "INSERT INTO task_reminders(org_id,task_id,user_id,due_on) VALUES($1,$2,$3,$4::date) ON CONFLICT DO NOTHING RETURNING task_id",
        [org, task.id, task.assignee, task.due],
      );
      if (receipt.rowCount)
        await insertNotification(tx, org, {
          kind: "update",
          userId: task.assignee,
          companyId: task.company === null ? null : Number(task.company),
          message: `Task due: ${task.title}`,
        });
      if (deliveryConfigured() && task.email_enabled)
        await enqueueDelivery(tx, org, {
          kind: "task",
          key: `task:${task.id}:${task.assignee}:${task.due}`,
          recipient: task.email,
          userId: task.assignee,
          taskId: task.id,
          subject: `Task due: ${task.title}`,
          ...emailParts(
            renderEmail({
              preheader: `Due ${task.due}. Open it, finish it or move the date.`,
              heading: "A task is due",
              paragraphs: [task.title],
              details: [["Due", task.due]],
              cta: {
                label: "Open the task",
                url: `${process.env.NEXT_PUBLIC_SITE_URL}/tasks/${task.id}`,
              },
              footnote:
                "You get these because a task is assigned to you. Turn reminder emails off in Settings → Notifications.",
            }),
          ),
        });
    }
    if (deliveryConfigured()) {
      const digests = (
        await tx.query<{ id: number; email: string; week: string }>(
          `SELECT u.id::float8 AS id,u.email,to_char(date_trunc('week',now() AT TIME ZONE o.timezone),'YYYY-MM-DD') AS week FROM delivery_preferences p JOIN users u ON u.id=p.user_id JOIN memberships m ON m.user_id=u.id AND m.deleted_at IS NULL JOIN organisations o ON o.id=p.org_id WHERE p.email_enabled AND p.weekly_digest AND u.deleted_at IS NULL`,
        )
      ).rows;
      const stats = (
        await tx.query<{ open: number; late: number; unowned: number }>(
          `SELECT count(*)::int AS open,count(*) FILTER(WHERE expected_close<(now() AT TIME ZONE(SELECT timezone FROM organisations LIMIT 1))::date)::int AS late,count(*) FILTER(WHERE owner_id IS NULL)::int AS unowned FROM deals d JOIN pipeline_stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND s.outcome='open'`,
        )
      ).rows[0];
      for (const recipient of digests)
        await enqueueDelivery(tx, org, {
          kind: "digest",
          key: `digest:${recipient.id}:${recipient.week}`,
          userId: recipient.id,
          recipient: recipient.email,
          subject: "Your weekly sales review",
          ...emailParts(
            renderEmail({
              preheader: `${stats.open} open deals, ${stats.late} past their close date.`,
              heading: "Your weekly sales review",
              paragraphs: [
                "Here is where the pipeline stands this week, counted from the deals themselves.",
              ],
              details: [
                ["Open deals", String(stats.open)],
                ["Past their close date", String(stats.late)],
                ["Without an owner", String(stats.unowned)],
              ],
              cta: {
                label: "Review next actions",
                url: `${process.env.NEXT_PUBLIC_SITE_URL}/review`,
              },
              footnote:
                "You get this weekly review because it is on in Settings → Notifications.",
            }),
          ),
        });
    }
    return due.length;
  });
}
export async function deliverWorkspace(
  org: number,
  send: typeof sendEmail = sendEmail,
) {
  if (!deliveryConfigured()) return 0;
  const sequencesAllowed = !(await billingWriteError(org));
  let sent = 0;
  for (let n = 0; n < 25; n++) {
    const claimed = await withOrg(org, async (tx) => {
      await tx.query(
        "UPDATE delivery_outbox o SET status='canceled',payload='' WHERE status='pending' AND EXISTS(SELECT 1 FROM email_suppressions x WHERE x.email=lower(o.recipient))",
      );
      await tx.query(
        "UPDATE delivery_outbox o SET status='canceled',payload='' WHERE status IN ('pending','sending') AND report_schedule_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM report_schedules s JOIN saved_reports r ON r.id=s.report_id WHERE s.id=o.report_schedule_id AND s.enabled AND r.deleted_at IS NULL)",
      );
      await tx.query(
        "UPDATE delivery_outbox o SET status='canceled',payload='' WHERE status IN ('pending','sending') AND enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sequence_enrollments e JOIN contacts c ON c.id=e.contact_id WHERE e.id=o.enrollment_id AND e.status='active' AND c.deleted_at IS NULL AND lower(c.email)=lower(o.recipient) AND NOT EXISTS(SELECT 1 FROM email_suppressions x WHERE x.email=lower(o.recipient)))",
      );
      // Invalidated recipients are canceled before leasing. An invitation can
      // be revoked while queued, and removed colleagues must stop receiving CRM data.
      await tx.query(
        `UPDATE delivery_outbox o SET status='canceled',payload='' WHERE status IN ('pending','sending') AND ((user_id IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=o.user_id AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND lower(u.email)=lower(o.recipient)) OR EXISTS(SELECT 1 FROM delivery_preferences p WHERE p.user_id=o.user_id AND (NOT p.email_enabled OR (o.kind='digest' AND NOT p.weekly_digest))))) OR (invitation_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM invitations i WHERE i.id=o.invitation_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now())) OR (task_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.id=o.task_id AND t.deleted_at IS NULL AND t.completed_at IS NULL AND t.assignee_id=o.user_id AND o.dedupe_key='task:'||t.id||':'||t.assignee_id||':'||to_char(t.due_on,'YYYY-MM-DD'))))`,
      );
      await tx.query(
        "UPDATE delivery_outbox SET status='failed',last_error='Delivery outcome requires review' WHERE status IN ('pending','sending') AND (attempts>=8 OR (attempts>0 AND created_at<now()-interval '23 hours')) AND (locked_until IS NULL OR locked_until<now())",
      );
      const row = (
        await tx.query<{
          id: string;
          recipient: string;
          subject: string;
          payload: string;
          attempts: number;
          created_us: string;
          reply_token: string | null;
        }>(
          `SELECT id,recipient,subject,payload,attempts,(extract(epoch FROM created_at)*1000000)::bigint::text AS created_us,(SELECT reply_token FROM sequence_enrollments e WHERE e.id=delivery_outbox.enrollment_id) AS reply_token FROM delivery_outbox WHERE ((status='pending' AND available_at<=now()) OR (status='sending' AND locked_until<now())) AND attempts<8 AND ($1::boolean OR kind<>'sequence') AND NOT EXISTS(SELECT 1 FROM email_suppressions x WHERE x.email=lower(delivery_outbox.recipient)) AND (enrollment_id IS NULL OR EXISTS(SELECT 1 FROM sequence_enrollments e JOIN email_sequences s ON s.id=e.sequence_id WHERE e.id=delivery_outbox.enrollment_id AND NOT s.paused)) ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1`,
          [sequencesAllowed],
        )
      ).rows[0];
      if (!row) return null;
      await tx.query(
        "UPDATE delivery_outbox SET status='sending',attempts=attempts+1,locked_until=now()+interval '2 minutes' WHERE id=$1",
        [row.id],
      );
      return { ...row, attempts: row.attempts + 1 };
    });
    if (!claimed) break;
    try {
      const email = unpackEmail(
        await unseal(claimed.payload, `delivery:${org}`),
      );
      const providerId = await send(
        claimed.recipient,
        claimed.subject,
        email.text,
        // The row's creation time is part of the key, not only its id: ids
        // restart after a data reset, and Resend refuses a reused
        // Idempotency-Key whose body differs (it remembers keys for 24h).
        // Retries of the same row still share one key, which is the point.
        `crm-delivery-${org}-${claimed.id}-${claimed.created_us}`,
        claimed.reply_token && sequenceReplyDomain()
          ? `reply+${claimed.reply_token}@${sequenceReplyDomain()}`
          : undefined,
        email.html,
      );
      await withOrg(org, async (tx) => {
        await tx.query(
          "UPDATE delivery_outbox SET status='sent',sent_at=now(),provider_id=$2,payload='',last_error=NULL WHERE id=$1 AND status='sending' AND attempts=$3",
          [claimed.id, providerId, claimed.attempts],
        );
        await tx.query(
          "INSERT INTO delivery_attempts(org_id,delivery_id,outcome) VALUES($1,$2,'accepted by provider')",
          [org, claimed.id],
        );
      });
      sent++;
    } catch {
      await withOrg(org, async (tx) => {
        await tx.query(
          "UPDATE delivery_outbox SET status=CASE WHEN attempts>=8 THEN 'failed' ELSE 'pending' END,available_at=now()+make_interval(secs=>$2),last_error='Provider request failed' WHERE id=$1 AND status='sending' AND attempts=$3",
          [
            claimed.id,
            Math.min(3600, 30 * 2 ** claimed.attempts),
            claimed.attempts,
          ],
        );
        await tx.query(
          "INSERT INTO delivery_attempts(org_id,delivery_id,outcome) VALUES($1,$2,'failed; retry scheduled if eligible')",
          [org, claimed.id],
        );
      });
    }
  }
  return sent;
}
async function sendEmail(
  to: string,
  subject: string,
  text: string,
  key: string,
  replyTo?: string,
  html?: string,
) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [to],
      subject,
      text,
      ...(html ? { html } : {}),
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("Email provider rejected request");
  const data = (await response.json()) as { id: string };
  return data.id;
}

/** Spread into `enqueueDelivery`: the rendered email as its body and html. */
export function emailParts(rendered: { html: string; text: string }) {
  return { body: rendered.text, html: rendered.html };
}
