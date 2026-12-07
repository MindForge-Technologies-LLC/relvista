import "server-only";
import { billingFor } from "@/lib/db/billing";
import { operationalError } from "@/lib/operational-error";
import { billingConfigured, planOfPrice, stripe, verifyPlanPrices } from "@/lib/stripe";

import { withOrg } from "@/lib/db/client";

/**
 * Keeping the subscription's editor count in step with the workspace.
 *
 * Every paid plan is one per-editor price, so the subscription has one item
 * and its quantity is the number of editors (at least one: Stripe will not
 * bill a quantity of zero, and a subscribed workspace always has its owner).
 *
 * Membership removal must succeed even if Stripe is unavailable. The
 * scheduled reconciliation retries drift; it never restores removed access.
 * A subscription with any other shape requires an explicit, reviewed fix.
 */
export async function syncSeats(orgId: number, strict = false): Promise<void> {
  if (!billingConfigured()) return;
  try {
    await withOrg(orgId, async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `billing-seats:${orgId}`,
      ]);
      const billing = await billingFor(orgId);
      if (
        !["active", "past-due"].includes(billing.state) ||
        !billing.stripeSubscriptionId
      )
        return;
      const client = stripe();
      await verifyPlanPrices(client);
      const sub = await client.subscriptions.retrieve(
        billing.stripeSubscriptionId,
      );
      const items = sub.items.data;
      const item = items.find((i) => planOfPrice(i.price.id) !== null);
      if (!item || items.length !== 1)
        throw new Error(
          "Legacy/unknown billing plan requires reviewed migration",
        );
      const quantity = Math.max(1, billing.seats);
      if (item.quantity === quantity) return;
      await client.subscriptions.update(sub.id, {
        proration_behavior: "create_prorations",
        items: [{ id: item.id, quantity }],
      });
    });
  } catch (error) {
    if (strict) throw error;
    operationalError("workspace_seat_sync_failed", error, {
      kind: "billing",
    });
  }
}
