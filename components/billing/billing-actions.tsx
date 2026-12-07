"use client";

import { useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import {
  changePlanAction,
  openBillingPortalAction,
  startCheckoutAction,
} from "@/app/actions/billing";
import { PAID_PLANS, PLAN_EDITOR_MINOR, PLAN_NAMES, type PaidPlan, type PlanId } from "@/lib/pricing";

/**
 * Choosing a plan, and the button that leaves for Stripe.
 *
 * Without a running subscription each paid plan opens Checkout. With one,
 * the other paid plan is a prorated switch done here, and everything else
 * (card, invoices, cancelling) is Stripe's portal.
 *
 * The actions return a URL rather than redirecting themselves: a redirect
 * thrown from inside a Server Action is awkward to distinguish from a
 * failure on the client, and this way an error can be shown in place.
 */
export default function BillingActions({
  plan,
  subscribed,
  hasCustomer,
  canManage,
}: {
  plan: PlanId;
  subscribed: boolean;
  hasCustomer: boolean;
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!canManage) {
    return (
      <p className="text-subtle text-[13px]">
        Only an owner can change billing. Ask whoever set this workspace up.
      </p>
    );
  }

  function leave(action: () => Promise<{ ok: boolean; url?: string; error?: string }>) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok || !result.url) {
        setError(result.error ?? "That did not work.");
        return;
      }
      window.location.href = result.url;
    });
  }

  function choose(target: PaidPlan) {
    if (!subscribed) return leave(() => startCheckoutAction(target));
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await changePlanAction(target);
      if (!result.ok) setError(result.error);
      else setNotice(`Switching to ${PLAN_NAMES[target]}. The change is prorated and shows here in a moment.`);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {PAID_PLANS.map((target) => {
          const current = subscribed && plan === target;
          return (
            <div key={target} className="border-border rounded-lg border p-4">
              <p className="text-[14px] font-medium">{PLAN_NAMES[target]}</p>
              <p className="text-subtle mt-1 text-[13px] tabular-nums">
                ${PLAN_EDITOR_MINOR[target] / 100} per editor / month
              </p>
              <Button
                variant={target === "standard" ? "primary" : "secondary"}
                size="sm"
                className="mt-3"
                disabled={pending || current}
                onClick={() => choose(target)}
              >
                {current
                  ? "Current plan"
                  : subscribed
                    ? `Switch to ${PLAN_NAMES[target]}`
                    : `Subscribe to ${PLAN_NAMES[target]}`}
              </Button>
            </div>
          );
        })}
      </div>

      {hasCustomer && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => leave(openBillingPortalAction)}>
            {pending ? "Opening…" : "Manage billing"}
          </Button>
          <span className="text-subtle text-[12px]">
            Opens Stripe, where you can change the card, download invoices or cancel.
          </span>
        </div>
      )}

      {notice && (
        <p role="status" className="text-[12px]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger text-[12px]">
          {error}
        </p>
      )}
    </div>
  );
}
