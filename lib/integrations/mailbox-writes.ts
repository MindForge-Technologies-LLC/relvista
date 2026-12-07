import "server-only";
import { withOrg } from "@/lib/db/client";
import { hashToken } from "@/lib/db/invitations";
import { seal, unseal } from "@/lib/secrets";
import {
  validMailboxOperation,
  type MailboxOperation,
} from "@/lib/mailbox-operations";
import { exchange, type Provider } from "./providers";
import { performProviderWrite } from "./provider-writes";
export async function executeMailboxOperation(
  org: number,
  user: number,
  provider: Provider,
  key: string,
  input: MailboxOperation,
  perform = performProviderWrite,
) {
  if (!/^[a-f0-9-]{36}$/.test(key) || !validMailboxOperation(input))
    return {
      ok: false as const,
      error: "Check the recipient, subject, content and event dates.",
    };
  const hash = await hashToken(JSON.stringify([provider, input]));
  const claimed = await withOrg(
    org,
    async (tx) => {
      const connection = (
        await tx.query<{ id: string; credentials: string }>(
          "SELECT id,credentials FROM mailbox_connections WHERE provider=$1 AND deleted_at IS NULL AND write_access FOR UPDATE",
          [provider],
        )
      ).rows[0];
      if (!connection)
        return {
          error:
            "Authorize sending and calendar editing for this connection first.",
        };
      const previous = (
        await tx.query<{ body_hash: string; status: string }>(
          "SELECT body_hash,status FROM mailbox_operations WHERE request_key=$1",
          [key],
        )
      ).rows[0];
      if (previous)
        return {
          previous: previous.body_hash === hash ? previous.status : "different",
        };
      let externalId: string | undefined;
      if (input.kind === "update_event" || input.kind === "delete_event") {
        const item = (
          await tx.query<{ external_id: string; remote_etag: string }>(
            "SELECT external_id,remote_etag FROM mailbox_items WHERE id=$1 AND connection_id=$2 AND kind='meeting' AND deleted_at IS NULL FOR SHARE",
            [input.itemId, connection.id],
          )
        ).rows[0];
        if (!item || item.remote_etag !== input.etag)
          return {
            error: "Calendar entry changed. Sync and reload before editing.",
          };
        externalId = item.external_id;
      }
      const row = (
        await tx.query<{ id: string }>(
          "INSERT INTO mailbox_operations(org_id,user_id,connection_id,request_key,body_hash,kind,payload) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [
            org,
            user,
            connection.id,
            key,
            hash,
            input.kind,
            await seal(
              JSON.stringify(input),
              `mailbox-operation:${org}:${user}`,
            ),
          ],
        )
      ).rows[0];
      return { id: row.id, connection, externalId };
    },
    user,
  );
  if ("error" in claimed) return { ok: false as const, error: claimed.error! };
  if ("previous" in claimed)
    return claimed.previous === "sent"
      ? { ok: true as const }
      : {
          ok: false as const,
          error:
            claimed.previous === "different"
              ? "This request ID was used for different content."
              : "This operation is pending or uncertain. Check your provider before creating another request.",
        };
  try {
    const scope = `mailbox:${org}:${user}:${provider}`;
    const tokens = await withOrg(
      org,
      async (tx) => {
        const row = (
          await tx.query<{ credentials: string }>(
            "SELECT credentials FROM mailbox_connections c WHERE id=$1 AND deleted_at IS NULL AND write_access AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=c.user_id AND m.deleted_at IS NULL AND m.role<>'viewer' AND u.deleted_at IS NULL) FOR UPDATE",
            [claimed.connection.id],
          )
        ).rows[0];
        if (!row) throw Error("Connection revoked");
        const refreshed = await exchange(provider, {
          grant_type: "refresh_token",
          refresh_token: await unseal(row.credentials, scope),
        });
        if (refreshed.refresh_token)
          await tx.query(
            "UPDATE mailbox_connections SET credentials=$2 WHERE id=$1",
            [claimed.connection.id, await seal(refreshed.refresh_token, scope)],
          );
        return refreshed;
      },
      user,
    );
    const ref = await perform(
      provider,
      tokens.access_token,
      input,
      key,
      claimed.externalId,
    );
    await withOrg(
      org,
      async (tx) => {
        await tx.query(
          "UPDATE mailbox_operations SET status='sent',provider_ref=$2,payload='',finished_at=now() WHERE id=$1",
          [claimed.id, ref],
        );
        if (input.kind === "update_event")
          await tx.query(
            "UPDATE mailbox_items SET remote_etag=NULL WHERE id=$1",
            [input.itemId],
          );
        if (input.kind === "delete_event")
          await tx.query(
            "UPDATE mailbox_items SET deleted_at=now() WHERE id=$1",
            [input.itemId],
          );
      },
      user,
    );
    return { ok: true as const };
  } catch {
    await withOrg(
      org,
      async (tx) => {
        await tx.query(
          "UPDATE mailbox_operations SET status='uncertain',payload='',error='Provider outcome not confirmed. Check the mailbox/calendar before creating another request.',finished_at=now() WHERE id=$1",
          [claimed.id],
        );
      },
      user,
    );
    return {
      ok: false as const,
      error:
        "Provider outcome not confirmed. Check your mailbox/calendar before creating another request.",
    };
  }
}
