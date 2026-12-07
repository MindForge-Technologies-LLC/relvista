import "server-only";
import Stripe from "stripe";
import { PAID_PLANS, PLAN_EDITOR_MINOR, type PaidPlan } from "@/lib/pricing";

/**
 * The Stripe client, and whether there is one.
 *
 * ## Built per call, not at import
 *
 * Same reason the database pool is: `next build` must not need a reachable
 * Stripe or a secret to produce a bundle, and on Workers a module-level
 * client would be constructed in an isolate that may never serve a billing
 * request.
 *
 * ## The fetch HTTP client is not optional
 *
 * Stripe's default transport is Node's `http`, which does not exist in
 * workerd. Without this the first call fails inside the SDK with something
 * that does not mention Workers at all.
 */
export function stripe() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY is not set. Billing cannot run without it.",
    );
  }

  return new Stripe(key, {
    httpClient: Stripe.createFetchHttpClient(),
    // Retries cost a request each and Workers are billed on CPU, not wall
    // clock; one retry covers a blip without turning an outage into a bill.
    maxNetworkRetries: 1,
  });
}

/**
 * The Stripe price each paid plan is sold at: one per-editor monthly price
 * per plan (Free has none).
 *
 * A price id rather than an amount: the amount lives at Stripe, where it is
 * the one on the invoice. `verifyPlanPrices` checks it against
 * lib/pricing.ts before anything is sold, so the page and the invoice agree.
 */
const PRICE_ENV: Record<PaidPlan, string> = {
  standard: "STRIPE_STANDARD_PRICE_ID",
  premium: "STRIPE_PREMIUM_PRICE_ID",
};

export function planPriceId(plan: PaidPlan) {
  const price = process.env[PRICE_ENV[plan]]?.trim();
  if (!price) throw new Error(`${PRICE_ENV[plan]} is not set.`);
  return price;
}

/** The paid plan a Stripe price id belongs to, or null when it is not ours. */
export function planOfPrice(priceId: string | null | undefined): PaidPlan | null {
  if (!priceId) return null;
  for (const plan of PAID_PLANS)
    if (process.env[PRICE_ENV[plan]]?.trim() === priceId) return plan;
  return null;
}

export function stripeWebhookSecret() {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set.");
  return secret;
}

/**
 * Whether billing is wired up at all.
 *
 * The product runs without Stripe — a fourteen-day trial needs no payment
 * provider — so the billing screen says "not configured" rather than
 * throwing. That is also the state every deploy is in before the secrets
 * are set, and a 500 there is a bad first impression of the one screen
 * somebody opens to give you money.
 */
export function billingConfigured() {
  return Boolean(
    process.env.STRIPE_SECRET_KEY?.trim() &&
    process.env.STRIPE_STANDARD_PRICE_ID?.trim() &&
    process.env.STRIPE_PREMIUM_PRICE_ID?.trim(),
  );
}

/** Where Stripe sends people back to. */
export function siteUrl() {
  const url = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!url) throw new Error("NEXT_PUBLIC_SITE_URL is not set.");
  return url.replace(/\/+$/, "");
}

/** Fail closed when the deployment's price ids do not match the published plans. */
export async function verifyPlanPrices(client: Stripe) {
  const prices = await Promise.all(PAID_PLANS.map((plan) => client.prices.retrieve(planPriceId(plan))));
  for (const [i, p] of prices.entries())
    if (
      !p.active ||
      p.currency !== "usd" ||
      p.unit_amount !== PLAN_EDITOR_MINOR[PAID_PLANS[i]] ||
      p.recurring?.interval !== "month" ||
      p.recurring.interval_count !== 1 ||
      p.recurring.usage_type !== "licensed" ||
      p.billing_scheme !== "per_unit"
    )
      throw new Error("Configured Stripe prices do not match the published plans");
  return prices;
}
