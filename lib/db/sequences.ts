import "server-only";
import { withOrg } from "./client";
import { text, id } from "@/lib/validation";
import { newToken, hashToken } from "./invitations";
import { seal, unseal } from "@/lib/secrets";
import { billingWriteError } from "./billing";
import { deliveryConfigured, enqueueDelivery } from "./delivery";
export type SequenceStep = { subject: string; body: string; delayDays: number };
export async function createSequence(
  org: number,
  actor: number,
  name: string,
  steps: SequenceStep[],
) {
  if (
    !text(name, 100, true) ||
    !Array.isArray(steps) ||
    steps.length < 1 ||
    steps.length > 10 ||
    !steps.every(
      (s) =>
        s &&
        text(s.subject, 200, true) &&
        text(s.body, 10000, true) &&
        Number.isInteger(s.delayDays) &&
        s.delayDays >= 0 &&
        s.delayDays <= 365,
    )
  )
    return {
      ok: false as const,
      error:
        "Use 1–10 steps, each with a subject, message and delay of 0–365 days.",
    };
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "INSERT INTO email_sequences(org_id,name,steps,created_by) VALUES($1,$2,$3::jsonb,$4)",
        [org, name.trim(), JSON.stringify(steps), actor],
      );
    },
    actor,
  );
  return { ok: true as const };
}
export async function enrollSequence(
  org: number,
  actor: number,
  sequence: number,
  contact: number,
  evidence: string,
  consent: boolean,
) {
  if (
    !id(sequence) ||
    !id(contact) ||
    consent !== true ||
    !text(evidence, 1000, true)
  )
    return {
      ok: false as const,
      error: "Record explicit email consent and its source before enrollment.",
    };
  return withOrg(
    org,
    async (tx) => {
      const row = (
        await tx.query<{ email: string }>(
          "SELECT email FROM contacts WHERE id=$1 AND deleted_at IS NULL AND email IS NOT NULL FOR SHARE",
          [contact],
        )
      ).rows[0];
      if (
        !row ||
        !(
          await tx.query("SELECT id FROM email_sequences WHERE id=$1", [
            sequence,
          ])
        ).rowCount
      )
        return {
          ok: false as const,
          error: "Choose a sequence and an active contact with email.",
        };
      if (
        (
          await tx.query(
            "SELECT id FROM email_suppressions WHERE email=lower($1)",
            [row.email],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "This email is unsubscribed or suppressed.",
        };
      const token = newToken();
      const inserted = await tx.query(
        "INSERT INTO sequence_enrollments(org_id,sequence_id,contact_id,consent_evidence,enrolled_by,unsubscribe_hash,unsubscribe_token,next_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()+(SELECT make_interval(days=>(steps->0->>'delayDays')::int) FROM email_sequences WHERE id=$2)) ON CONFLICT(sequence_id,contact_id) DO NOTHING RETURNING id",
        [
          org,
          sequence,
          contact,
          evidence,
          actor,
          await hashToken(token),
          await seal(token, `unsubscribe:${org}`),
        ],
      );
      return inserted.rowCount
        ? { ok: true as const }
        : { ok: false as const, error: "This contact was already enrolled." };
    },
    actor,
  );
}
export async function scheduleSequences(org: number) {
  if (
    !deliveryConfigured() ||
    !process.env.EMAIL_POSTAL_ADDRESS ||
    (await billingWriteError(org))
  )
    return 0;
  return withOrg(org, async (tx) => {
    const rows = (
      await tx.query<{
        id: number;
        step_index: number;
        steps: SequenceStep[];
        email: string;
        unsubscribe_token: string;
      }>(
        `SELECT e.id::float8 AS id,e.step_index,s.steps,c.email,e.unsubscribe_token FROM sequence_enrollments e JOIN email_sequences s ON s.id=e.sequence_id JOIN contacts c ON c.id=e.contact_id WHERE e.status='active' AND e.next_at<=now() AND NOT EXISTS(SELECT 1 FROM delivery_outbox q WHERE q.dedupe_key='sequence:'||e.id||':'||e.step_index AND q.status<>'sent') AND NOT s.paused AND c.deleted_at IS NULL AND c.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM email_suppressions x WHERE x.email=lower(c.email)) ORDER BY e.id FOR UPDATE OF e SKIP LOCKED LIMIT 100`,
      )
    ).rows;
    let count = 0;
    for (const row of rows) {
      const key = `sequence:${row.id}:${row.step_index}`;
      const delivery = (
        await tx.query<{ status: string; sent_at: Date }>(
          "SELECT status,sent_at FROM delivery_outbox WHERE dedupe_key=$1",
          [key],
        )
      ).rows[0];
      if (delivery?.status === "sent") {
        const next = row.step_index + 1;
        await tx.query(
          "UPDATE sequence_enrollments SET step_index=$2,status=CASE WHEN $3 THEN 'completed' ELSE 'active' END,next_at=$4::timestamptz+make_interval(days=>$5) WHERE id=$1",
          [
            row.id,
            next,
            next >= row.steps.length,
            delivery.sent_at,
            row.steps[next]?.delayDays ?? 0,
          ],
        );
        continue;
      }
      if (delivery) continue;
      if (
        !(
          await tx.query(
            "SELECT id FROM sequence_enrollments WHERE id=$1 AND next_at<=now()",
            [row.id],
          )
        ).rowCount
      )
        continue;
      const step = row.steps[row.step_index];
      if (!step) continue;
      const token = await unseal(row.unsubscribe_token, `unsubscribe:${org}`);
      await enqueueDelivery(tx, org, {
        kind: "sequence",
        enrollmentId: row.id,
        key,
        recipient: row.email,
        subject: step.subject,
        body: `${step.body}\n\n${process.env.EMAIL_POSTAL_ADDRESS}\nUnsubscribe: ${process.env.NEXT_PUBLIC_SITE_URL}/unsubscribe/${token}`,
      });
      count++;
    }
    return count;
  });
}
export async function unsubscribeSequence(org: number, enrollment: number) {
  await withOrg(org, async (tx) => {
    const row = (
      await tx.query<{ email: string }>(
        "SELECT c.email FROM sequence_enrollments e JOIN contacts c ON c.id=e.contact_id WHERE e.id=$1",
        [enrollment],
      )
    ).rows[0];
    if (!row) return;
    await tx.query(
      "INSERT INTO email_suppressions(org_id,email,reason) VALUES($1,lower($2),'unsubscribed') ON CONFLICT(org_id,email) DO NOTHING",
      [org, row.email],
    );
    await tx.query(
      "UPDATE sequence_enrollments SET status='unsubscribed' WHERE contact_id IN (SELECT id FROM contacts WHERE lower(email)=lower($1)) AND status='active'",
      [row.email],
    );
    await tx.query(
      "UPDATE delivery_outbox SET status='canceled',payload='' WHERE kind='sequence' AND lower(recipient)=lower($1) AND status='pending'",
      [row.email],
    );
  });
}
