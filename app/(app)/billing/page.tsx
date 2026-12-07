import Link from "next/link";
import PageHeader from "@/components/_common/page-header";
import BillingActions from "@/components/billing/billing-actions";
import { requireContext } from "@/lib/auth/context";
import { TRIAL_DAYS, billingFor, type Billing } from "@/lib/db/billing";
import { FREE_EDITOR_LIMIT, PLAN_EDITOR_MINOR, PLAN_NAMES } from "@/lib/pricing";
import { billingConfigured, stripe, verifyPlanPrices } from "@/lib/stripe";

/**
 * What this workspace is on, and what it costs.
 *
 * ## The prices are checked against Stripe, not just written here
 *
 * The figures shown come from lib/pricing.ts, and the page only offers a
 * plan for sale when Stripe's prices match them (`verifyPlanPrices`). If
 * Stripe cannot be reached, or the prices disagree, the page still renders
 * and says so — better than quoting a figure the invoice will not show, and
 * far better than a 500 on the screen somebody opened to give you money.
 */
function headline(billing: Billing): { title: string; body: string } {
  switch (billing.state) {
    case "trialing":
      return {
        title: "Premium trial",
        body: `Every workspace gets ${TRIAL_DAYS} days of Premium. Nothing has been charged and no card is on file. Afterwards the workspace moves to Free unless you subscribe.`,
      };
    case "active":
      return {
        title: `${PLAN_NAMES[billing.plan]} plan`,
        body: `Billed per editor each month; viewers are free.`,
      };
    case "past-due":
      return {
        title: `${PLAN_NAMES[billing.plan]} plan — payment failed`,
        body: "The last charge did not go through. Nothing is locked — update the card and Stripe will retry.",
      };
    default:
      return billing.overEditorLimit
        ? {
            title: "Free plan — read-only",
            body: `Free allows ${FREE_EDITOR_LIMIT} editors and this workspace has ${billing.seats}. Your data is all still here: make extra editors viewers in Settings, or subscribe below.`,
          }
        : {
            title: "Free plan",
            body: `The core CRM for up to ${FREE_EDITOR_LIMIT} editors, free for good. Subscribe for reports, forms, email logging, automations and the API.`,
          };
  }
}

async function pricesVerified() {
  if (!billingConfigured()) return false;
  try {
    await verifyPlanPrices(stripe());
    return true;
  } catch {
    return false;
  }
}

export default async function BillingPage() {
  const context = await requireContext();
  if (!context) return null;

  const [billing, verified] = await Promise.all([billingFor(context.org.id), pricesVerified()]);
  const copy = headline(billing);
  const subscribed = billing.state === "active" || billing.state === "past-due";

  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-10">
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        <PageHeader title="Billing" description={context.org.name} />

        <div className="border-border bg-card rounded-lg border p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[15px] font-medium">{copy.title}</h3>
            {billing.state === "trialing" && (
              <span className="text-subtle text-[13px] tabular-nums">
                {billing.trialDaysLeft} {billing.trialDaysLeft === 1 ? "day" : "days"} left
              </span>
            )}
            {billing.currentPeriodEnd && subscribed && (
              <span className="text-subtle text-[13px]">
                {billing.cancelAtPeriodEnd ? "Ends" : "Renews"} {billing.currentPeriodEnd.slice(0, 10)}
              </span>
            )}
          </div>

          <p className="text-subtle mt-2 text-[13px] leading-relaxed">{copy.body}</p>

          <dl className="border-border mt-5 grid grid-cols-2 gap-4 border-t pt-5 text-[13px]">
            <div>
              <dt className="text-subtle">Editors in use</dt>
              <dd className="text-foreground mt-1 tabular-nums">
                {billing.seats}
                {billing.editorLimit !== null && ` of ${billing.editorLimit}`}
              </dd>
            </div>
            <div>
              <dt className="text-subtle">Price</dt>
              <dd className="text-foreground mt-1">
                {subscribed && billing.plan !== "free"
                  ? `$${PLAN_EDITOR_MINOR[billing.plan] / 100} per editor / month`
                  : "Free"}
              </dd>
            </div>
          </dl>
        </div>

        {!billingConfigured() || !verified ? (
          <p className="border-border text-subtle rounded-lg border border-dashed px-5 py-6 text-[13px] leading-relaxed">
            Paid plans cannot be bought on this deployment right now. Everything on your current plan keeps
            working. Contact support if this does not clear up.
          </p>
        ) : (
          <BillingActions
            plan={billing.plan}
            subscribed={subscribed}
            hasCustomer={billing.stripeCustomerId !== null}
            canManage={context.org.role === "owner"}
          />
        )}

        <p className="text-subtle text-[12px] leading-relaxed">
          Owners, admins and members count as editors; viewers are free on every plan. Standard is $
          {PLAN_EDITOR_MINOR.standard / 100} and Premium ${PLAN_EDITOR_MINOR.premium / 100} per editor per month,
          before applicable tax. Changes are prorated. Payment is handled entirely by Stripe — no card details
          reach this application.{" "}
          <Link href="/pricing" className="underline">
            Compare the plans
          </Link>
        </p>
      </div>
    </section>
  );
}
