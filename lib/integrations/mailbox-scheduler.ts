import "server-only";
import { withOrg } from "@/lib/db/client";
import { billingWriteError, featureError } from "@/lib/db/billing";
import { newToken } from "@/lib/db/invitations";
import { syncMailbox } from "./mailboxes";
import type { Provider } from "./providers";
export async function setMailboxAutoSync(
  org: number,
  user: number,
  provider: Provider,
  enabled: boolean,
) {
  return withOrg(
    org,
    async (tx) => {
      const result = await tx.query(
        "UPDATE mailbox_connections SET auto_sync=$2,next_sync_at=now(),sync_lease=NULL,sync_failures=0,sync_error=NULL WHERE provider=$1 AND deleted_at IS NULL RETURNING id",
        [provider, enabled],
      );
      return result.rowCount
        ? { ok: true as const }
        : { ok: false as const, error: "Connect this provider first." };
    },
    user,
  );
}
/** Leases prevent overlapping scheduled requests from syncing the same private
 * mailbox. A crash becomes retryable after five minutes; provider errors back
 * off without logging tokens, addresses or message contents. */
export async function syncDueMailboxes(
  org: number,
  sync: typeof syncMailbox = syncMailbox,
) {
  // Read-only, or a plan without email and calendar sync: nothing to poll.
  if ((await billingWriteError(org)) || (await featureError(org, "emailLogging")))
    return { synced: 0, failed: 0 };
  const lease = newToken();
  const due = await withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{ user_id: string; provider: Provider }>(
          "SELECT * FROM app_claim_mailbox_syncs($1,$2)",
          [org, lease],
        )
      ).rows,
  );
  let synced = 0,
    failed = 0;
  for (const row of due) {
    const user = Number(row.user_id);
    let success = false;
    try {
      await sync(org, user, row.provider, false, lease);
      success = true;
      synced++;
    } catch {
      failed++;
    }
    await withOrg(
      org,
      async (tx) => {
        await tx.query(
          `UPDATE mailbox_connections SET sync_lease=NULL,sync_failures=CASE WHEN $3 THEN 0 ELSE least(sync_failures+1,10) END,sync_error=CASE WHEN $3 THEN NULL ELSE 'Sync failed. Retry later or reconnect if consent expired.' END,next_sync_at=now()+make_interval(secs=>CASE WHEN $3 THEN 900 ELSE least(86400,(900*power(2,least(sync_failures,6)))::int) END) WHERE provider=$1 AND sync_lease=$2`,
          [row.provider, lease, success],
        );
      },
      user,
    );
  }
  return { synced, failed };
}
