import "server-only";
import { featureError } from "@/lib/db/billing";
import { withOrg, unscoped } from "./client";
import { emailAddress } from "./sequence-replies";

/**
 * BCC logging (migration 0060). Gmail inbox sync needs a restricted Google
 * scope with a paid yearly security assessment, so instead each member gets a
 * private address; mail they BCC to it is logged against matching contacts.
 *
 * The domain is its own setting rather than RESEND_REPLY_DOMAIN, although both
 * name the same Resend receiving domain: setting the reply domain also routes
 * every sequence reply away from the rep, and the two should be switched on
 * independently.
 */
export function emailLogDomain() {
  const value = (process.env.EMAIL_LOG_DOMAIN ?? "").trim().toLowerCase();
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(value)
    ? value
    : null;
}

const address = (token: string, domain: string) => `log+${token}@${domain}`;

/** The member's live address, issued on first request. Null when the
 * receiving domain is not configured, so the page can say so. */
export async function emailLogAddress(org: number, user: number) {
  const domain = emailLogDomain();
  if (!domain) return null;
  return withOrg(
    org,
    async (tx) => {
      const existing = (
        await tx.query<{ token: string }>(
          "SELECT token FROM email_log_addresses WHERE user_id=$1 AND revoked_at IS NULL",
          [user],
        )
      ).rows[0];
      if (existing) return address(existing.token, domain);
      // ON CONFLICT covers two first visits racing; the loser reads the winner.
      await tx.query(
        "INSERT INTO email_log_addresses(org_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [org, user],
      );
      const row = (
        await tx.query<{ token: string }>(
          "SELECT token FROM email_log_addresses WHERE user_id=$1 AND revoked_at IS NULL",
          [user],
        )
      ).rows[0];
      return address(row.token, domain);
    },
    user,
  );
}

/** Revoke the current address and issue another, for a leaked address. */
export async function rotateEmailLogAddress(org: number, user: number) {
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "UPDATE email_log_addresses SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
        [user],
      );
      await tx.query(
        "INSERT INTO email_log_addresses(org_id,user_id) VALUES($1,$2)",
        [org, user],
      );
    },
    user,
  );
}

type Received = {
  from?: string;
  to?: string[] | null;
  cc?: string[] | null;
  subject?: string | null;
  created_at?: string;
  headers?: Record<string, string> | null;
};

/** Called only after signature verification, for every email.received event.
 * Returns without effect unless a recipient is a log+ address on our domain. */
export async function receiveEmailLog(
  eventId: string,
  data: {
    email_id?: string;
    to?: string[];
    cc?: string[];
    bcc?: string[];
    received_for?: string[];
  },
) {
  const domain = emailLogDomain();
  if (!domain) return;
  // A BCC recipient is not in the To header, so look at every list Resend
  // gives, including the envelope recipients (received_for).
  const routed = [
    ...(data.to ?? []),
    ...(data.cc ?? []),
    ...(data.bcc ?? []),
    ...(data.received_for ?? []),
  ]
    .filter((v): v is string => typeof v === "string")
    .map(emailAddress)
    .filter((a) => a.endsWith(`@${domain}`))
    .map((a) => a.slice(0, -domain.length - 1))
    .filter((local) => /^log\+[a-f0-9]{32}$/.test(local))
    .map((local) => local.slice(4));
  const tokens = [...new Set(routed)];
  if (!tokens.length) return;
  if (!data.email_id) throw Error("Incomplete inbound event");
  const response = await fetch(
    `https://api.resend.com/emails/receiving/${encodeURIComponent(data.email_id)}`,
    {
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    },
  );
  if (!response.ok) throw Error("Inbound metadata unavailable");
  const email = (await response.json()) as Received;
  const headers = Object.fromEntries(
    Object.entries(email.headers ?? {}).map(([k, v]) => [
      k.toLowerCase(),
      String(v).toLowerCase(),
    ]),
  );
  if (
    (headers["auto-submitted"] && headers["auto-submitted"] !== "no") ||
    ["bulk", "list", "junk"].includes(headers.precedence)
  )
    return;
  if (!email.from || !email.created_at) throw Error("Incomplete inbound email");
  const sentAt = email.created_at;
  if (!Number.isFinite(Date.parse(sentAt)) || Date.parse(sentAt) > Date.now() + 300000)
    return;
  const sender = emailAddress(email.from);
  // Recipients the rep wrote to: our own receiving domain is never a contact.
  const recipients = [
    ...new Set(
      [...(email.to ?? []), ...(email.cc ?? [])]
        .filter((v): v is string => typeof v === "string")
        .map(emailAddress)
        .filter((a) => a && a !== sender && !a.endsWith(`@${domain}`)),
    ),
  ].slice(0, 50);
  if (!recipients.length) return;
  for (const token of tokens) {
    const identity = await unscoped.emailLogIdentity(token);
    if (!identity) continue;
    if (await featureError(identity.orgId, "emailLogging")) continue;
    await logEmail(identity, eventId, sender, recipients, email.subject ?? "", sentAt);
  }
}

export async function logEmail(
  identity: { orgId: number; userId: number; id: number },
  eventId: string,
  sender: string,
  recipients: string[],
  subject: string,
  sentAt: string,
) {
  return withOrg(
    identity.orgId,
    async (tx) => {
      // The token routes; this authorises. Only mail the member sent from
      // their own sign-in address, while they may still write here, is logged.
      const member = (
        await tx.query<{ email: string }>(
          "SELECT u.email FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 AND m.deleted_at IS NULL AND m.role<>'viewer' AND u.deleted_at IS NULL",
          [identity.userId],
        )
      ).rows[0];
      if (!member || member.email.toLowerCase() !== sender) return 0;
      const receipt = await tx.query(
        "INSERT INTO email_log_receipts(org_id,address_id,provider_event_id,received_at) VALUES($1,$2,$3,$4::timestamptz) ON CONFLICT DO NOTHING RETURNING id",
        [identity.orgId, identity.id, eventId, sentAt],
      );
      if (!receipt.rowCount) return 0;
      const contacts = (
        await tx.query<{ id: string; company_id: string | null }>(
          "SELECT DISTINCT ON (lower(email)) id,company_id FROM contacts WHERE deleted_at IS NULL AND lower(email)=ANY($1::text[]) ORDER BY lower(email),id",
          [recipients],
        )
      ).rows;
      for (const contact of contacts)
        await tx.query(
          "INSERT INTO activities(org_id,user_id,company_id,contact_id,kind,subject,body,occurred_at) VALUES($1,$2,$3,$4,'email',$5,$6,$7::timestamptz)",
          [
            identity.orgId,
            identity.userId,
            contact.company_id,
            contact.id,
            subject.slice(0, 200) || "(no subject)",
            `Logged by BCC. To: ${recipients.join(", ")}`.slice(0, 1000),
            sentAt,
          ],
        );
      return contacts.length;
    },
    identity.userId,
  );
}
