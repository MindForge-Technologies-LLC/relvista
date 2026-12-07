import { operationalError } from "@/lib/operational-error";
import Stripe from "stripe";
import { reconcileBillingEvent } from "@/lib/db/billing-reconciliation";
import { currentStripeSubscription } from "@/lib/stripe-reconciliation";
import { stripe, stripeWebhookSecret } from "@/lib/stripe";

/**
 * What Stripe tells us after the fact.
 *
 * Checkout happens on Stripe's pages, so the browser never comes back with
 * anything trustworthy about what was agreed — the success URL is just a
 * redirect anybody can type. This route is the only place a subscription's
 * state is learned, and it is why `subscriptions` is written here and
 * nowhere else.
 *
 * ## The signature is the whole of the security
 *
 * This endpoint is unauthenticated by necessity: Stripe has no session.
 * Anybody can POST to it, so a body that is not signed with the endpoint's
 * secret is discarded before it is parsed as anything meaningful. That means
 * the *raw* body — `request.text()`, never `request.json()`, because
 * re-serialising changes bytes and the signature covers bytes.
 *
 * `constructEventAsync` with the SubtleCrypto provider, not
 * `constructEvent`: the synchronous one needs Node's crypto, which workerd
 * does not have.
 */
export const dynamic = "force-dynamic";

/** Events that change what an organisation is entitled to. */
const HANDLED = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("No signature", { status: 400 });

  const body = await request.text();

  let event: Stripe.Event;
  try {
    const client = stripe();
    event = await client.webhooks.constructEventAsync(
      body,
      signature,
      stripeWebhookSecret(),
      undefined,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch (error) {
    // A bad signature is a 400 and nothing else: not logged with the body,
    // which is attacker-controlled, and not retried by Stripe.
    operationalError("stripe_webhook_signature_rejected", error);
    return new Response("Bad signature", { status: 400 });
  }

  if (!HANDLED.has(event.type)) {
    // 200 rather than 404. Anything else and Stripe retries an event this
    // endpoint will never care about, for days.
    return Response.json({ received: true, handled: false });
  }

  const subscription = event.data.object as Stripe.Subscription;
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer?.id;

  if (!customerId) return Response.json({ received: true, handled: false });

  try {
    const result = await reconcileBillingEvent(customerId, event.id, () =>
      currentStripeSubscription(stripe(), customerId),
    );
    return Response.json({ received: true, handled: result !== "unknown" });
  } catch (error) {
    operationalError("stripe_reconciliation_failed", error);
    return new Response("Please retry", { status: 503 });
  }
}
