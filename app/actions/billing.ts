"use server";
import { operationalError } from "@/lib/operational-error";

import { consumeActionQuota } from "@/lib/db/action-rate-limit";
import { PAID_PLANS, PLAN_NAMES, trialCarryOver, type PaidPlan } from "@/lib/pricing";
import { requireContext } from "@/lib/auth/context";
import { billingFor, recordStripeCustomer, seatCount } from "@/lib/db/billing";
import {
  billingConfigured,
  planOfPrice,
  planPriceId,
  siteUrl,
  stripe,
  verifyPlanPrices,
} from "@/lib/stripe";

/**
 * Starting and managing a subscription.
 *
 * Both of these hand off to a Stripe-hosted page and return its URL. No card
 * details ever reach this Worker, which is what keeps the PCI surface at
 * roughly nothing and SCA somebody else's problem.
 *
 * ## Owners only
 *
 * Not owners and admins. Agreeing to a recurring charge on the company's
 * card is a different kind of decision from adding a pipeline, and an admin
 * who can invite colleagues should not thereby be able to change what the
 * company pays.
 */

export type BillingLinkResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

async function owner() {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (context.org.role !== "owner") {
    return { ok: false as const, error: "Only an owner can change billing." };
  }
  if (!billingConfigured()) {
    return {
      ok: false as const,
      error: "Billing is not set up on this deployment yet.",
    };
  }
  if (!(await consumeActionQuota(context.org.id, context.user.id, "billing")))
    return {
      ok: false as const,
      error: "Too many billing requests. Try again in one minute.",
    };
  return { ok: true as const, context };
}

const isPaidPlan = (plan: unknown): plan is PaidPlan =>
  typeof plan === "string" && (PAID_PLANS as string[]).includes(plan);

export async function startCheckoutAction(plan: unknown): Promise<BillingLinkResult> {
  if (!isPaidPlan(plan)) return { ok: false, error: "Choose Standard or Premium." };
  const gate = await owner();
  if (!gate.ok) return gate;
  const { org, user } = gate.context;

  try {
    const client = stripe();
    const billing = await billingFor(org.id);

    /*
     * The customer is created before Checkout and remembered immediately,
     * not after payment. A customer that exists at Stripe and is unknown
     * here is one whose webhooks cannot be attributed to anybody — and
     * that is exactly the window somebody abandons Checkout in.
     */
    if (billing.state === "active" || billing.state === "past-due") {
      return {
        ok: false,
        error: "This workspace already has a subscription. Use Manage billing.",
      };
    }
    let customerId = billing.stripeCustomerId;
    if (!customerId) {
      const customer = await client.customers.create(
        {
          email: user.email,
          name: org.name,
          // So a human in the Stripe dashboard can tell who this is without
          // joining anything.
          metadata: { org_id: String(org.id), org_slug: org.slug },
        },
        { idempotencyKey: `crm-customer-${org.id}` },
      );
      customerId = await recordStripeCustomer(org.id, customer.id);
    }

    await verifyPlanPrices(client);
    const editors = Math.max(1, await seatCount(org.id));
    const session = await client.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      // One line: the plan's per-editor price for the editors there are right
      // now. syncSeats keeps the quantity in step after this; `seats` on the
      // row records what Stripe was last told.
      line_items: [{ price: planPriceId(plan), quantity: editors }],
      client_reference_id: String(org.id),
      subscription_data: {
        metadata: { org_id: String(org.id), plan },
        /*
         * Subscribing early must not cost the rest of the free trial.
         * Without this, a team that subscribed on day 3 was charged that
         * day and lost eleven trial days the pricing page promised. Stripe
         * refuses a trial_end less than 48 hours away, so the last two days
         * of a trial bill immediately — a day or two at most.
         */
        ...(trialCarryOver(billing.trialEndsAt)
          ? { trial_end: trialCarryOver(billing.trialEndsAt)! }
          : {}),
      },
      success_url: `${siteUrl()}/billing?checkout=done`,
      cancel_url: `${siteUrl()}/billing`,
      allow_promotion_codes: true,
      // Stripe Tax calculates tax; registration and remittance remain the
      // business’s responsibility.
      automatic_tax: { enabled: true },
      /*
       * Business buyers in the UK and EU need to enter a VAT number so the
       * invoice is correct and reverse charge can apply. Stripe requires the
       * customer's name to be updatable for tax IDs on an existing customer.
       */
      tax_id_collection: { enabled: true },
      customer_update: { address: "auto", name: "auto" },
    });

    if (!session.url)
      return { ok: false, error: "Stripe did not return a checkout link." };
    return { ok: true, url: session.url };
  } catch (error) {
    // Provider exceptions can contain credentials or customer data; log only
    // allowlisted diagnostics, never the raw exception.
    operationalError("stripe_checkout_failed", error);
    return { ok: false, error: "Could not open checkout. Please try again." };
  }
}

export type ChangePlanResult = { ok: true } | { ok: false; error: string };

/**
 * Moving a running subscription between Standard and Premium.
 *
 * The plan's single price item is swapped in place, prorated, so the change
 * shows on the next invoice and nobody is charged twice for the month. The
 * webhook that follows records the new plan; until it arrives the page still
 * shows the old one, which is the honest state.
 */
export async function changePlanAction(plan: unknown): Promise<ChangePlanResult> {
  if (!isPaidPlan(plan)) return { ok: false, error: "Choose Standard or Premium." };
  const gate = await owner();
  if (!gate.ok) return gate;
  const { org } = gate.context;
  const billing = await billingFor(org.id);
  if (!billing.stripeSubscriptionId || !(billing.state === "active" || billing.state === "past-due"))
    return { ok: false, error: "There is no running subscription to change. Subscribe instead." };
  if (billing.plan === plan) return { ok: false, error: `This workspace is already on ${PLAN_NAMES[plan]}.` };
  try {
    const client = stripe();
    await verifyPlanPrices(client);
    const sub = await client.subscriptions.retrieve(billing.stripeSubscriptionId);
    const items = sub.items.data;
    const item = items.find((i) => planOfPrice(i.price.id) !== null);
    if (!item || items.length !== 1)
      return { ok: false, error: "This subscription needs a manual change. Write to support." };
    await client.subscriptions.update(sub.id, {
      proration_behavior: "create_prorations",
      items: [{ id: item.id, price: planPriceId(plan), quantity: Math.max(1, billing.seats) }],
      metadata: { ...sub.metadata, plan },
    });
    return { ok: true };
  } catch (error) {
    operationalError("stripe_plan_change_failed", error);
    return { ok: false, error: "Could not change the plan. Please try again." };
  }
}

export async function openBillingPortalAction(): Promise<BillingLinkResult> {
  const gate = await owner();
  if (!gate.ok) return gate;
  const { org } = gate.context;

  const billing = await billingFor(org.id);
  if (!billing.stripeCustomerId) {
    return { ok: false, error: "There is no subscription to manage yet." };
  }

  try {
    const session = await stripe().billingPortal.sessions.create({
      customer: billing.stripeCustomerId,
      return_url: `${siteUrl()}/billing`,
    });
    return { ok: true, url: session.url };
  } catch (error) {
    operationalError("stripe_portal_failed", error);
    return {
      ok: false,
      error: "Could not open the billing portal. Please try again.",
    };
  }
}
