import "server-only";
import { withOrg, unscoped } from "./client";
export function sequenceReplyDomain() {
  const value = (process.env.RESEND_REPLY_DOMAIN ?? "").trim().toLowerCase();
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(value)
    ? value
    : null;
}
export function emailAddress(value: string) {
  return (value.match(/<([^<>]+)>/)?.[1] ?? value).trim().toLowerCase();
}
export async function recordSequenceReply(
  org: number,
  enrollment: number,
  event: string,
  sender: string,
  receivedAt: string,
) {
  if (
    !Number.isFinite(Date.parse(receivedAt)) ||
    Date.parse(receivedAt) > Date.now() + 300000
  )
    return false;
  return withOrg(org, async (tx) => {
    const row = (
      await tx.query(
        "SELECT id FROM sequence_enrollments e WHERE id=$1 AND EXISTS(SELECT 1 FROM delivery_outbox o WHERE o.enrollment_id=e.id AND o.status='sent' AND lower(o.recipient)=$2 AND o.sent_at<=$3::timestamptz) FOR UPDATE",
        [enrollment, emailAddress(sender), receivedAt],
      )
    ).rows[0];
    if (!row) return false;
    const receipt = await tx.query(
      "INSERT INTO sequence_reply_receipts(org_id,enrollment_id,provider_event_id,received_at) VALUES($1,$2,$3,$4::timestamptz) ON CONFLICT DO NOTHING RETURNING id",
      [org, enrollment, event, receivedAt],
    );
    if (!receipt.rowCount) return true;
    await tx.query(
      "UPDATE sequence_enrollments SET status='replied' WHERE id=$1 AND status='active'",
      [enrollment],
    );
    await tx.query(
      "UPDATE delivery_outbox SET status='canceled',payload='' WHERE enrollment_id=$1 AND status='pending'",
      [enrollment],
    );
    return true;
  });
}
/** Called only after signature verification. Retrieve metadata to exclude
 * automatic responses; no received body or attachment is persisted. */
export async function receiveSequenceReply(
  eventId: string,
  data: {
    email_id?: string;
    to?: string[];
    from?: string;
    created_at?: string;
  },
) {
  const domain = sequenceReplyDomain();
  if (!domain || !Array.isArray(data.to)) return;
  const matches = data.to
    .map(emailAddress)
    .map((address) =>
      address.endsWith(`@${domain}`)
        ? address.slice(0, -domain.length - 1)
        : "",
    )
    .filter((local) => /^reply\+[a-f0-9]{32}$/.test(local));
  if (!matches.length) return;
  if (!data.email_id || !data.from || !data.created_at)
    throw Error("Incomplete inbound event");
  const response = await fetch(
    `https://api.resend.com/emails/receiving/${encodeURIComponent(data.email_id)}`,
    {
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    },
  );
  if (!response.ok) throw Error("Inbound metadata unavailable");
  const email = (await response.json()) as { headers?: Record<string, string> };
  const headers = Object.fromEntries(
    Object.entries(email.headers ?? {}).map(([k, v]) => [
      k.toLowerCase(),
      v.toLowerCase(),
    ]),
  );
  if (
    (headers["auto-submitted"] && headers["auto-submitted"] !== "no") ||
    ["bulk", "list", "junk"].includes(headers.precedence)
  )
    return;
  for (const local of matches) {
    const identity = await unscoped.sequenceReplyIdentity(local.slice(6));
    if (identity)
      await recordSequenceReply(
        identity.orgId,
        identity.id,
        eventId,
        data.from,
        data.created_at,
      );
  }
}
