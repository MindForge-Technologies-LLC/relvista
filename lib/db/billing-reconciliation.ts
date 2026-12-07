import "server-only";
import { unscoped, withOrg } from "@/lib/db/client";
import type { SubscriptionEvent } from "@/lib/db/billing";

/** The fetch runs after the row lock, not before it. Otherwise two handlers
 * can fetch different snapshots and commit them in the opposite order.
 */
export async function reconcileBillingEvent(
  customerId: string,
  eventId: string,
  currentSubscription: () => Promise<SubscriptionEvent>,
): Promise<"unknown" | "duplicate" | "applied"> {
  const orgId = await unscoped.billingOrg(customerId);
  if (orgId === null) return "unknown";
  return withOrg(orgId, async (tx) => {
    const locked = await tx.query(
      "SELECT id FROM subscriptions WHERE stripe_customer_id = $1 FOR UPDATE", [customerId],
    );
    if (!locked.rows.length) return "unknown";
    const receipt = await tx.query(
      `INSERT INTO billing_events (org_id, event_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING event_id`, [orgId, eventId],
    );
    if (!receipt.rows.length) return "duplicate";
    const current = await currentSubscription();
    if (current.customerId !== customerId) throw new Error("Stripe customer mismatch");
    // The plan is kept when Stripe no longer reports one (an ended
    // subscription has no live item); an ended subscription is Free anyway.
    await tx.query(
      `UPDATE subscriptions SET stripe_subscription_id = $2, status = $3,
         seats = $4, current_period_end = $5::timestamptz,
         cancel_at_period_end = $6, plan = coalesce($7, plan), updated_at = now()
       WHERE stripe_customer_id = $1`,
      [customerId, current.subscriptionId, current.status, current.seats ?? 0,
        current.periodEnd, current.cancelAtPeriodEnd ?? false, current.plan ?? null],
    );
    return "applied";
  });
}
