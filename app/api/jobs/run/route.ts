import { syncDueMailboxes } from "@/lib/integrations/mailbox-scheduler";
import { validJobAuthorization } from "@/lib/job-auth";
import { unscoped, withOrg } from "@/lib/db/client";
import {
  scheduleWorkspaceDeliveries,
  deliverWorkspace,
} from "@/lib/db/delivery";
import { deliverWebhooks } from "@/lib/db/webhooks";
import { scheduleReportDeliveries } from "@/lib/db/report-delivery";
import { scheduleSequences } from "@/lib/db/sequences";
import { scheduleRenewalReminders } from "@/lib/db/renewals";
import { runAutomations } from "@/lib/db/automations";
import { syncSeats } from "@/lib/stripe-seats";
import { billingConfigured, stripe } from "@/lib/stripe";
import { currentStripeSubscription } from "@/lib/stripe-reconciliation";
import { reconcileBillingEvent } from "@/lib/db/billing-reconciliation";
import { scheduleBillingNotices } from "@/lib/db/billing-notices";
import { billingFor, hasFeature } from "@/lib/db/billing";
export async function POST(request: Request) {
  const secret = process.env.CRM_JOB_SECRET;
  if (!secret || secret.length < 32)
    return new Response("Scheduler is not configured", { status: 503 });
  if (!validJobAuthorization(request.headers.get("authorization"), secret))
    return new Response("Unauthorized", { status: 401 });
  const cursor = new URL(request.url).searchParams.get("after") ?? "0";
  if (!/^\d{1,15}$/.test(cursor))
    return new Response("Invalid cursor", { status: 400 });
  const task = new URL(request.url).searchParams.get("task") ?? "deliveries";
  if (!["deliveries", "mailboxes"].includes(task))
    return new Response("Invalid task", { status: 400 });
  const batchSize = task === "mailboxes" ? 1 : 5;
  const ids = (await unscoped.jobOrganisations(Number(cursor))).slice(
    0,
    batchSize,
  );
  let sent = 0;
  const failures: number[] = [];
  for (const org of ids) {
    try {
      /*
       * What the workspace's plan includes decides which jobs run for it.
       * A job for a feature the plan lacks is skipped, not failed: its
       * configuration is kept and resumes when the plan includes it again.
       */
      const billing = await billingFor(org);
      if (task === "mailboxes") {
        if (!hasFeature(billing, "emailLogging")) continue;
        const result = await syncDueMailboxes(org);
        if (result.failed) failures.push(org);
        continue;
      }
      // Before the delivery pass, so a renewal follow-up that is already due
      // gets its reminder queued in this sweep rather than the next one.
      await scheduleRenewalReminders(org);
      // Before deliveries, so an automation's email leaves in this sweep.
      if (hasFeature(billing, "automations")) await runAutomations(org);
      await scheduleWorkspaceDeliveries(org);
      if (hasFeature(billing, "savedReports")) await scheduleReportDeliveries(org);
      if (hasFeature(billing, "sequences")) await scheduleSequences(org);
      sent += await deliverWorkspace(org);
      if (hasFeature(billing, "api")) await deliverWebhooks(org);
      if (billingConfigured()) {
        // Billing notices read billing state, so they are queued after the
        // reconciliation below and leave on the next sweep, fifteen minutes
        // later. Queuing them first would let a stale cached status choose
        // the wrong email.
        await syncSeats(org, true);
        const customer = await withOrg(
          org,
          async (tx) =>
            (
              await tx.query<{ id: string }>(
                "SELECT stripe_customer_id AS id FROM subscriptions WHERE stripe_customer_id IS NOT NULL LIMIT 1",
              )
            ).rows[0]?.id,
        );
        if (customer)
          await reconcileBillingEvent(
            customer,
            `scheduled:${org}:${Math.floor(Date.now() / 3600000)}`,
            () => currentStripeSubscription(stripe(), customer),
          );
        // Only with billing configured: telling an owner to subscribe when
        // the billing page cannot take a subscription is a dead end.
        await scheduleBillingNotices(org);
      }
    } catch {
      if (!failures.includes(org)) failures.push(org);
    }
  }
  return Response.json(
    {
      processed: ids.length,
      sent,
      failures,
      nextCursor: ids.length === batchSize ? ids[ids.length - 1] : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
