import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { currentStripeSubscription } from "@/lib/stripe-reconciliation";

function clientFor(subscriptions: Partial<Stripe.Subscription>[]) {
  return { subscriptions: { list: vi.fn(() => (async function* () {
    for (const subscription of subscriptions) yield subscription;
  })()) } } as unknown as Stripe;
}

const subscription = (id: string, status: Stripe.Subscription.Status, created: number, price = "price_standard") => ({
  id, status, created, cancel_at_period_end: false,
  items: { data: [{ quantity: 3, current_period_end: 1900000000, price: { id: price } }] },
}) as unknown as Stripe.Subscription;

beforeEach(() => {
  vi.stubEnv("STRIPE_STANDARD_PRICE_ID", "price_standard");
  vi.stubEnv("STRIPE_PREMIUM_PRICE_ID", "price_premium");
});

describe("Stripe's current state", () => {
  it("keeps the replacement subscription when an older cancellation arrives", async () => {
    const client = clientFor([subscription("old", "canceled", 1), subscription("replacement", "active", 2)]);
    expect(await currentStripeSubscription(client, "cus_1")).toMatchObject({
      customerId: "cus_1", subscriptionId: "replacement", status: "active", seats: 3, plan: "standard",
    });
  });
  it("reads the plan from the price", async () => {
    const client = clientFor([subscription("sub", "active", 1, "price_premium")]);
    expect(await currentStripeSubscription(client, "cus_1")).toMatchObject({ plan: "premium", seats: 3 });
  });
  it("refuses a price that is not one of the plans", async () => {
    const client = clientFor([subscription("sub", "active", 1, "price_old_workspace")]);
    await expect(currentStripeSubscription(client, "cus_1")).rejects.toThrow("Unexpected workspace subscription items");
  });
  it("preserves a trial when only an abandoned checkout exists", async () => {
    expect(await currentStripeSubscription(clientFor([]), "cus_1")).toMatchObject({
      status: "incomplete", subscriptionId: null,
    });
  });
  it("reports cancellation when every subscription is canceled", async () => {
    const client = clientFor([subscription("old", "canceled", 1), subscription("newer", "canceled", 2)]);
    expect(await currentStripeSubscription(client, "cus_1")).toMatchObject({ subscriptionId: "newer", status: "canceled" });
  });
  it("refuses to guess which of two active subscriptions to bill", async () => {
    const client = clientFor([subscription("one", "active", 1), subscription("two", "active", 2)]);
    await expect(currentStripeSubscription(client, "cus_1")).rejects.toThrow("multiple live subscriptions");
  });
});
