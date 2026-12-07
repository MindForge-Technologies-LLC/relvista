import "server-only";
import { withOrg } from "./client";
export async function recordDeliveryReceipt(
  org: number,
  delivery: number,
  event: string,
  type: string,
) {
  return withOrg(org, async (tx) => {
    const row = (
      await tx.query<{ recipient: string }>(
        "SELECT recipient FROM delivery_outbox WHERE id=$1 FOR UPDATE",
        [delivery],
      )
    ).rows[0];
    if (!row) return false;
    const receipt = await tx.query(
      "INSERT INTO delivery_receipts(org_id,delivery_id,event_id,event_type) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",
      [org, delivery, event, type],
    );
    if (!receipt.rowCount) return true;
    if (type === "email.delivered")
      await tx.query(
        "UPDATE delivery_outbox SET delivered_at=coalesce(delivered_at,now()) WHERE id=$1",
        [delivery],
      );
    else if (type === "email.bounced" || type === "email.complained") {
      await tx.query(
        "UPDATE delivery_outbox SET bounced_at=coalesce(bounced_at,now()),last_error=$2 WHERE id=$1",
        [delivery, type],
      );
      // Never trust recipient addresses in callbacks. Suppression uses the
      // address we actually sent to and applies to future deliveries too.
      await tx.query(
        "INSERT INTO email_suppressions(org_id,email,reason) VALUES($1,lower($2),$3) ON CONFLICT(org_id,email) DO NOTHING",
        [org, row.recipient, type],
      );
      await tx.query(
        "UPDATE sequence_enrollments SET status='bounced' WHERE status='active' AND contact_id IN (SELECT id FROM contacts WHERE lower(email)=lower($1))",
        [row.recipient],
      );
      await tx.query(
        "UPDATE delivery_outbox SET status='canceled',payload='' WHERE lower(recipient)=lower($1) AND status='pending'",
        [row.recipient],
      );
    }
    return true;
  });
}
