import "server-only";
import { withOrg } from "@/lib/db/client";
import { seal, unseal } from "@/lib/secrets";
import { hashToken, newToken } from "@/lib/db/invitations";
import {
  providerConfig,
  exchange,
  fetchMailbox,
  type Provider,
} from "./providers";
export async function startConnection(
  org: number,
  user: number,
  provider: Provider,
  writeAccess = false,
) {
  const c = providerConfig(provider),
    state = newToken(),
    verifier = newToken();
  const challenge = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ).toString("base64url");
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "INSERT INTO oauth_requests(org_id,user_id,provider,state_hash,verifier,write_access) VALUES($1,$2,$3,$4,$5,$6)",
        [
          org,
          user,
          provider,
          await hashToken(state),
          await seal(verifier, `oauth:${org}:${user}`),
          writeAccess,
        ],
      );
    },
    user,
  );
  const url = new URL(c.authorize);
  url.search = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: "code",
    scope:
      c.scope +
      (writeAccess
        ? provider === "google"
          ? " https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar.events"
          : " https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/Calendars.ReadWrite"
        : ""),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(provider === "google"
      ? { access_type: "offline", prompt: "consent" }
      : {}),
  }).toString();
  return url.href;
}
export async function finishConnection(
  org: number,
  user: number,
  provider: Provider,
  state: string,
  code: string,
) {
  if (!/^[a-f0-9]{64}$/.test(state) || !code || code.length > 10000)
    throw Error("Invalid OAuth callback");
  // Consume state before network access, so callback replay cannot exchange twice.
  const authorization = await withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{ verifier: string; write_access: boolean }>(
          "UPDATE oauth_requests SET used_at=now() WHERE state_hash=$1 AND provider=$2 AND used_at IS NULL AND expires_at>now() RETURNING verifier,write_access",
          [await hashToken(state), provider],
        )
      ).rows[0],
    user,
  );
  if (!authorization) throw Error("Expired authorization request");
  const tokens = await exchange(provider, {
    grant_type: "authorization_code",
    code,
    code_verifier: await unseal(authorization.verifier, `oauth:${org}:${user}`),
  });
  if (!tokens.refresh_token)
    throw Error(
      "Offline access was not granted. Reconnect and approve offline access.",
    );
  if (authorization.write_access) {
    const grants = (tokens.scope ?? "").split(" ");
    const required =
      provider === "google"
        ? [
            "https://www.googleapis.com/auth/gmail.send",
            "https://www.googleapis.com/auth/calendar.events",
          ]
        : ["Mail.Send", "Calendars.ReadWrite"];
    if (
      !required.every((scope) =>
        grants.some((grant) => grant === scope || grant.endsWith("/" + scope)),
      )
    )
      throw Error("Sending/calendar permissions were not granted");
  }
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        `INSERT INTO mailbox_connections(org_id,user_id,provider,credentials,write_access) VALUES($1,$2,$3,$4,$5) ON CONFLICT(org_id,user_id,provider) DO UPDATE SET credentials=excluded.credentials,write_access=excluded.write_access,sync_state='{}'::jsonb,deleted_at=NULL,mail_cursor=NULL,calendar_cursor=NULL,auto_sync=false,sync_lease=NULL,sync_error=NULL,sync_failures=0`,
        [
          org,
          user,
          provider,
          await seal(
            tokens.refresh_token!,
            `mailbox:${org}:${user}:${provider}`,
          ),
          authorization.write_access,
        ],
      );
    },
    user,
  );
}
export async function syncMailbox(
  org: number,
  user: number,
  provider: Provider,
  older = false,
  automaticLease?: string,
) {
  const count = await withOrg(
    org,
    async (tx) => {
      const row = (
        await tx.query<{
          sync_state: import("./provider-delta").SyncState;
          id: string;
          credentials: string;
          mail_cursor: string | null;
          calendar_cursor: string | null;
        }>(
          "SELECT id,credentials,mail_cursor,calendar_cursor,sync_state FROM mailbox_connections WHERE provider=$1 AND deleted_at IS NULL AND ($2::text IS NULL OR (auto_sync AND sync_lease=$2 AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=mailbox_connections.user_id AND m.deleted_at IS NULL AND m.role<>'viewer' AND u.deleted_at IS NULL))) FOR UPDATE",
          [provider, automaticLease ?? null],
        )
      ).rows[0];
      if (!row) throw Error("Connect a mailbox first");
      const scope = `mailbox:${org}:${user}:${provider}`;
      const tokens = await exchange(provider, {
        grant_type: "refresh_token",
        refresh_token: await unseal(row.credentials, scope),
      });
      // Persist rotated refresh tokens before fetching content. A later API error
      // must not strand the connection with an invalidated old token.
      if (tokens.refresh_token)
        await tx.query(
          "UPDATE mailbox_connections SET credentials=$2 WHERE id=$1",
          [row.id, await seal(tokens.refresh_token, scope)],
        );
      await tx.query("SAVEPOINT mailbox_content");
      let result: Awaited<ReturnType<typeof fetchMailbox>>;
      try {
        result = await fetchMailbox(
          provider,
          tokens.access_token,
          older ? row.mail_cursor : null,
          older ? row.calendar_cursor : null,
          undefined,
          row.sync_state,
        );
        for (const item of result.items)
          await tx.query(
            `INSERT INTO mailbox_items(org_id,user_id,connection_id,external_id,kind,subject,sender,occurred_at,remote_etag,ends_at,sync_generation) VALUES($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10::timestamptz,$11) ON CONFLICT(connection_id,kind,external_id) DO UPDATE SET subject=excluded.subject,sender=excluded.sender,occurred_at=excluded.occurred_at,remote_etag=excluded.remote_etag,ends_at=excluded.ends_at,sync_generation=excluded.sync_generation,deleted_at=NULL`,
            [
              org,
              user,
              row.id,
              item.externalId,
              item.kind,
              item.subject.slice(0, 500),
              item.sender.slice(0, 500),
              item.occurredAt,
              item.etag ?? null,
              item.endsAt ?? null,
              result.state?.[item.kind === "email" ? "mail" : "calendar"]
                ?.generation ?? null,
            ],
          );
        for (const removed of result.removed ?? [])
          await tx.query(
            "UPDATE mailbox_items SET deleted_at=now(),subject='',sender='',remote_etag=NULL WHERE connection_id=$1 AND kind=$2 AND external_id=$3",
            [row.id, removed.kind, removed.externalId],
          );
        for (const sweep of result.sweep ?? [])
          await tx.query(
            "UPDATE mailbox_items SET deleted_at=now(),subject='',sender='',remote_etag=NULL WHERE connection_id=$1 AND kind=$2 AND sync_generation IS DISTINCT FROM $3 AND deleted_at IS NULL",
            [row.id, sweep.kind, sweep.generation],
          );
        if (result.state)
          await tx.query(
            "UPDATE mailbox_connections SET sync_state=$2::jsonb WHERE id=$1",
            [row.id, JSON.stringify(result.state)],
          );
        if (automaticLease)
          await tx.query(
            "UPDATE mailbox_connections SET last_synced_at=now() WHERE id=$1",
            [row.id],
          );
        else
          await tx.query(
            "UPDATE mailbox_connections SET mail_cursor=$2,calendar_cursor=$3,last_synced_at=now() WHERE id=$1",
            [row.id, result.mailCursor, result.calendarCursor],
          );
        return result.items.length;
      } catch {
        await tx.query("ROLLBACK TO SAVEPOINT mailbox_content");
        return -1;
      }
    },
    user,
  );
  if (count < 0)
    throw new Error("Mailbox fetch failed; refreshed credentials retained");
  return count;
}
export async function disconnectMailbox(
  org: number,
  user: number,
  provider: Provider,
) {
  await withOrg(
    org,
    async (tx) => {
      const rows = await tx.query<{ id: string }>(
        "UPDATE mailbox_connections SET credentials='',sync_state='{}'::jsonb,deleted_at=now(),mail_cursor=NULL,calendar_cursor=NULL,auto_sync=false,sync_lease=NULL WHERE provider=$1 RETURNING id",
        [provider],
      );
      for (const row of rows.rows) {
        await tx.query(
          "UPDATE mailbox_operations SET payload='' WHERE connection_id=$1",
          [row.id],
        );
        await tx.query(
          "UPDATE mailbox_items SET subject='',sender='',deleted_at=now() WHERE connection_id=$1",
          [row.id],
        );
      }
    },
    user,
  );
}
export async function shareMailboxItem(
  org: number,
  user: number,
  item: number,
  company: number,
  deal: number | null,
) {
  return withOrg(
    org,
    async (tx) => {
      const row = (
        await tx.query<{
          id: string;
          subject: string;
          sender: string;
          kind: string;
          occurred_at: Date;
          shared_activity_id: string | null;
        }>(
          "SELECT * FROM mailbox_items WHERE id=$1 AND deleted_at IS NULL AND occurred_at<=now() FOR UPDATE",
          [item],
        )
      ).rows[0];
      if (!row)
        return {
          ok: false as const,
          error: "This item is unavailable or scheduled in the future.",
        };
      if (row.shared_activity_id) return { ok: true as const };
      if (
        !(
          await tx.query(
            "SELECT id FROM companies WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
            [company],
          )
        ).rowCount
      )
        return { ok: false as const, error: "Choose an account." };
      if (
        deal !== null &&
        !(
          await tx.query(
            "SELECT id FROM deals WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR SHARE",
            [deal, company],
          )
        ).rowCount
      )
        return { ok: false as const, error: "Choose a deal on this account." };
      const activity = (
        await tx.query<{ id: string }>(
          "INSERT INTO activities(org_id,user_id,company_id,deal_id,kind,subject,body,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [
            org,
            user,
            company,
            deal,
            row.kind,
            row.subject.slice(0, 200),
            `Shared from connected ${row.kind}: ${row.sender}`,
            row.occurred_at,
          ],
        )
      ).rows[0];
      await tx.query(
        "UPDATE mailbox_items SET shared_activity_id=$2 WHERE id=$1",
        [item, activity.id],
      );
      return { ok: true as const };
    },
    user,
  );
}
