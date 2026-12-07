import "server-only";
import { withOrg } from "./client";
import { billingFor, TRIAL_DAYS, type Billing } from "./billing";
import { deliveryConfigured, emailParts, enqueueDelivery } from "./delivery";
import { renderEmail } from "@/lib/email/layout";

/**
 * Telling a workspace's owners about its billing, by email.
 *
 * The in-app banner already says all of this, and that is the problem: the
 * person who most needs to hear "your trial ends on Friday" is the owner who
 * set the workspace up and then let the team use it. They are not looking at
 * the banner.
 *
 * ## Once, by construction
 *
 * Every notice is keyed on the event it describes, not on the sweep that
 * noticed it: the trial ending is one event per workspace, a failed payment
 * is one per billing period, a cancellation is one per subscription. The
 * outbox's unique `(org_id, dedupe_key)` turns a second sweep into a no-op,
 * so the scheduler can run every fifteen minutes without anyone being told
 * twice.
 *
 * ## Derived from state, not from webhooks
 *
 * The notices read the same `billingFor` the banner reads, after the
 * scheduled Stripe reconciliation has run. A webhook that arrived out of
 * order, or not at all, still ends in the right email, because the email
 * follows what is true now rather than what one event said.
 *
 * ## What is deliberately not here
 *
 * Payment receipts and invoices. Stripe sends those itself, from its own
 * records, when "Successful payments" is turned on in the Stripe dashboard
 * (Settings → Customer emails). A receipt written here would be a second,
 * less authoritative copy of a financial document.
 */

/** How many days before the end of the trial the warning goes out. */
export const TRIAL_WARNING_DAYS = 3;

/**
 * A trial that ended long ago is not news. Without this window, the first
 * sweep after email is configured would tell every old, abandoned workspace
 * that its trial "has ended" — months after the fact.
 */
export const TRIAL_ENDED_WINDOW_DAYS = 7;

export type BillingNotice = { key: string; subject: string; body: string };

export function billingNotice(
  billing: Billing,
  daysSinceTrialEnded: number,
  site: string,
): BillingNotice | null {
  const link = `${site}/billing`;
  switch (billing.state) {
    case "trialing": {
      const left = billing.trialDaysLeft ?? TRIAL_DAYS;
      if (left > TRIAL_WARNING_DAYS) return null;
      const when = left <= 1 ? "tomorrow" : `in ${left} days`;
      return {
        key: "trial-ending",
        subject: `Your trial ends ${when}`,
        body: [
          `Your workspace's free trial ends ${when}.`,
          "",
          "After that the workspace moves to the Free plan: everything stays, the core CRM keeps working for up to three editors, and Premium features such as reports, automations, sequences and the API stop until you subscribe. With more than three editors the workspace becomes read-only until it fits or subscribes.",
          "",
          `Start a subscription: ${link}`,
        ].join("\n"),
      };
    }
    case "trial-expired":
      if (daysSinceTrialEnded > TRIAL_ENDED_WINDOW_DAYS) return null;
      return {
        key: "trial-ended",
        subject: "Your trial has ended",
        body: [
          "Your workspace's free trial has ended, so it is now on the Free plan.",
          "",
          "Nothing has been deleted. The core CRM keeps working for up to three editors; with more, the workspace is read-only until it fits. Subscribe to Standard or Premium to bring back reports, forms, automations and the rest.",
          "",
          `Start a subscription: ${link}`,
        ].join("\n"),
      };
    case "past-due":
      return {
        key: `past-due:${billing.currentPeriodEnd ?? "unknown"}`,
        subject: "A payment for your workspace failed",
        body: [
          "The latest payment for your workspace's subscription did not go through.",
          "",
          "The workspace stays fully usable on its plan while the card is updated. If the payment keeps failing, the subscription will end and the workspace will move to the Free plan.",
          "",
          `Update the payment method: ${link}`,
        ].join("\n"),
      };
    case "canceled":
      // No subscription id means this is not a real cancellation (the row is
      // missing or never reached Stripe), so there is nothing to tell anyone.
      if (!billing.stripeSubscriptionId) return null;
      return {
        key: `canceled:${billing.stripeSubscriptionId}`,
        subject: "Your subscription has ended",
        body: [
          "Your workspace's subscription has ended, so the workspace is now on the Free plan.",
          "",
          "Everything is kept. The core CRM keeps working for up to three editors; with more, the workspace is read-only until it fits. Restart the subscription to bring back the paid features.",
          "",
          `Restart the subscription: ${link}`,
        ].join("\n"),
      };
    case "active":
      return null;
  }
}

/**
 * Queue the current notice, if any, for every owner. Returns how many owners
 * a new notice was queued for (zero when it had already been sent).
 */
export async function scheduleBillingNotices(org: number): Promise<number> {
  if (!deliveryConfigured()) return 0;
  const billing = await billingFor(org);
  return withOrg(org, async (tx) => {
    const { rows } = await tx.query<{ days: number }>(
      `SELECT floor(extract(epoch FROM now() - (created_at + make_interval(days => $1::int))) / 86400)::int AS days
         FROM organisations WHERE id = $2::bigint`,
      [TRIAL_DAYS, org],
    );
    const notice = billingNotice(
      billing,
      rows[0]?.days ?? Number.POSITIVE_INFINITY,
      process.env.NEXT_PUBLIC_SITE_URL!,
    );
    if (!notice) return 0;
    const owners = (
      await tx.query<{ id: number; email: string }>(
        `SELECT u.id::float8 AS id, u.email
           FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.role = 'owner' AND m.deleted_at IS NULL AND u.deleted_at IS NULL
          ORDER BY u.id`,
      )
    ).rows;
    let queued = 0;
    for (const owner of owners) {
      const before = await tx.query(
        "SELECT 1 FROM delivery_outbox WHERE dedupe_key = $1",
        [`billing:${notice.key}:${owner.id}`],
      );
      if (before.rowCount) continue;
      await enqueueDelivery(tx, org, {
        kind: "billing",
        key: `billing:${notice.key}:${owner.id}`,
        userId: owner.id,
        recipient: owner.email,
        subject: notice.subject,
        // Billing notices are short prose with the billing link inside;
        // the layout adds the button to the billing page.
        ...emailParts(
          renderEmail({
            preheader: notice.body.split("\n")[0].slice(0, 90),
            heading: notice.subject,
            paragraphs: notice.body
              .split("\n")
              .map((line) => line.trim())
              .filter((line) => line && !/^https?:\/\//.test(line)),
            cta: {
              label: "Open billing",
              url: `${process.env.NEXT_PUBLIC_SITE_URL}/billing`,
            },
            footnote: "You get billing emails because you own this Relvista workspace.",
          }),
        ),
      });
      queued++;
    }
    return queued;
  });
}
