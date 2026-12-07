import "server-only";
import { withOrg } from "./client";
const quotas = {
  invite: 10,
  mailbox_write: 20,
  export: 5,
  billing: 10,
} as const;
export type LimitedAction = keyof typeof quotas;
export async function consumeActionQuota(
  org: number,
  user: number,
  action: LimitedAction,
) {
  const limit = quotas[action];
  return withOrg(
    org,
    async (tx) => {
      // Atomic UPSERT serializes concurrent attempts from different Worker isolates.
      // Saturate rejected counters to avoid integer overflow during sustained abuse.
      const result = await tx.query<{ requests: number }>(
        `INSERT INTO action_rate_limits(org_id,user_id,action) VALUES($1,$2,$3)
   ON CONFLICT(org_id,user_id,action) DO UPDATE SET
    requests=CASE WHEN action_rate_limits.window_start<date_trunc('minute',now()) THEN 1 ELSE LEAST(action_rate_limits.requests+1,$4+1) END,
    window_start=date_trunc('minute',now()) RETURNING requests`,
        [org, user, action, limit],
      );
      return result.rows[0].requests <= limit;
    },
    user,
  );
}
