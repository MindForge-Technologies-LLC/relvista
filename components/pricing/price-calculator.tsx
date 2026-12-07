"use client";

import { useState } from "react";
import TeamSelector from "@/components/kokonutui/team-selector";
import {
  FREE_EDITOR_LIMIT,
  PLAN_EDITOR_MINOR,
  PLAN_NAMES,
  PLAN_ORDER,
  monthlyMinor,
  type PlanId,
} from "@/lib/pricing";

/**
 * "What would we pay?" — the one question a pricing page has to answer.
 *
 * Uses the same `monthlyMinor` that Checkout's quantity is built from, so the
 * figure here is the figure charged (before tax). Viewers are not counted
 * because they are free on every plan. Free stops at its editor limit.
 */
const usd = (minor: number) =>
  (minor / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 });

export default function PriceCalculator() {
  const [plan, setPlan] = useState<PlanId>("standard");
  const [editors, setEditors] = useState(5);
  const max = plan === "free" ? FREE_EDITOR_LIMIT : 200;
  const shown = Math.min(editors, max);

  return (
    <div className="border-border bg-card rounded-2xl border p-5 sm:p-6">
      <p className="text-[14px] font-medium">Work out your price</p>
      <div role="radiogroup" aria-label="Plan" className="bg-muted mt-4 inline-flex rounded-lg p-1">
        {PLAN_ORDER.map((p) => (
          // eslint-disable-next-line no-restricted-syntax -- Each option is a radio in this segmented plan picker, not a standalone action button.
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={plan === p}
            onClick={() => setPlan(p)}
            className={`rounded-md px-3 py-1.5 text-[13px] ${plan === p ? "bg-card text-foreground shadow-sm" : "text-subtle hover:text-foreground"}`}
          >
            {PLAN_NAMES[p]}
          </button>
        ))}
      </div>
      <p className="text-subtle mt-5 text-[13px]">
        How many people edit records? Owners, admins and members count as editors. Viewers are free and unlimited.
      </p>
      {/*
        Editor count: Kokonut UI "Team Selector" (MIT, kokonutui.com), added
        30 Nov 2026 in place of a plain -/+ stepper. Seats show as open,
        numbered slots (no sample names), the number can be dragged or typed
        with the arrow keys, and Free stops at its editor limit. The price
        line stays below, from monthlyMinor, so the figure shown is still the
        figure Checkout charges.
      */}
      <TeamSelector
        className="mt-4"
        label="Editors"
        members={[]}
        value={shown}
        onChange={setEditors}
        min={1}
        max={max}
      />
      <dl className="border-border mt-6 flex flex-col gap-2 border-t pt-5 text-[13px]">
        <div className="flex justify-between gap-4">
          <dt className="text-subtle">
            {plan === "free"
              ? `Free, up to ${FREE_EDITOR_LIMIT} editors`
              : `${shown} ${shown === 1 ? "editor" : "editors"} × ${usd(PLAN_EDITOR_MINOR[plan])}`}
          </dt>
          <dd className="tabular-nums">{usd(monthlyMinor(plan, shown))}</dd>
        </div>
        <div className="flex justify-between gap-4 pt-2 text-[15px] font-medium">
          <dt>Per month</dt>
          <dd className="tabular-nums">{usd(monthlyMinor(plan, shown))}</dd>
        </div>
      </dl>
      <p className="text-subtle mt-3 text-[12px]">
        {plan === "free"
          ? `More than ${FREE_EDITOR_LIMIT} editors needs Standard or Premium.`
          : "Before tax, which is added at checkout where it applies."}
      </p>
    </div>
  );
}
