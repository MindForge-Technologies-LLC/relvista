import "server-only";
import { planOfPrice } from "@/lib/stripe";
import type Stripe from "stripe";
import type { SubscriptionEvent } from "@/lib/db/billing";

/** Read the customer, not just the event's subscription: a cancellation of
 * an older subscription must not cancel the replacement subscription.
 */
export async function currentStripeSubscription(
  client: Stripe,
  customerId: string,
): Promise<SubscriptionEvent> {
  const subscriptions: Stripe.Subscription[] = [];
  for await (const subscription of client.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 100,
  }))
    subscriptions.push(subscription);
  const live = subscriptions.filter((s) =>
    ["active", "trialing", "past_due", "unpaid", "paused"].includes(s.status),
  );
  if (live.length > 1)
    throw new Error(
      "Customer has multiple live subscriptions; reconcile billing manually",
    );
  const subscription =
    live[0] ?? subscriptions.sort((a, b) => b.created - a.created)[0];
  /*
   * Every paid plan is one per-editor price, so the plan is the plan of that
   * price and the seats are its quantity. Anything else on the subscription
   * is a shape this code did not create, and is refused rather than guessed.
   */
  const items = subscription?.items.data ?? [];
  const item = items[0];
  const plan = planOfPrice(item?.price?.id);
  if (items.length > 1 || (item && !plan))
    throw new Error("Unexpected workspace subscription items");
  const seconds = item?.current_period_end;
  return {
    customerId,
    subscriptionId: subscription?.id ?? null,
    status: subscription?.status ?? "incomplete",
    plan,
    seats: item?.quantity ?? 0,
    periodEnd: seconds == null ? null : new Date(seconds * 1000).toISOString(),
    cancelAtPeriodEnd: subscription?.cancel_at_period_end ?? false,
  };
}
