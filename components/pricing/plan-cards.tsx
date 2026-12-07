import Button from "@/components/_ui/button";
import { TRIAL_DAYS } from "@/lib/db/billing";
import {
  COMPARISON_SECTIONS,
  FREE_EDITOR_LIMIT,
  PLAN_EDITOR_MINOR,
  PLAN_NAMES,
  PLAN_ORDER,
  PLAN_SUMMARY,
  planIncludes,
  type PlanId,
} from "@/lib/pricing";

/**
 * The three plans side by side. Prices and what each plan adds come from
 * lib/pricing.ts, the same constants Checkout charges and the server
 * enforces, so a card cannot promise what the product refuses.
 */
const usd = (minor: number) =>
  (minor / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** What a plan adds over the one below it: its first few gated rows. */
function additions(plan: PlanId) {
  const below = PLAN_ORDER[PLAN_ORDER.indexOf(plan) - 1];
  return COMPARISON_SECTIONS.flatMap((s) => s.rows)
    .filter((r) => r.feature && planIncludes(plan, r.feature) && (!below || !planIncludes(below, r.feature)))
    .map((r) => r.label);
}

const FREE_HIGHLIGHTS = [
  `Up to ${FREE_EDITOR_LIMIT} editors, unlimited free viewers`,
  "Accounts, contacts and deal pipelines",
  "Tasks, calendar and reminders",
  "Lead inbox, bulk edits and merging",
  "CSV import and full export",
];

export default function PlanCards({ ctaHref, signedIn = false }: { ctaHref: string; signedIn?: boolean }) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {PLAN_ORDER.map((plan) => {
        const featured = plan === "standard";
        const lines =
          plan === "free"
            ? FREE_HIGHLIGHTS
            : [
                plan === "standard" ? "Everything in Free, unlimited editors" : "Everything in Standard",
                ...additions(plan),
              ];
        return (
          <div
            key={plan}
            className={`bg-card flex flex-col rounded-2xl border p-6 ${featured ? "border-primary/40 ring-primary/15 ring-4" : "border-border"}`}
          >
            <p className="text-[15px] font-medium">{PLAN_NAMES[plan]}</p>
            <p className="text-subtle mt-1 min-h-[40px] text-[13px] leading-relaxed">{PLAN_SUMMARY[plan]}</p>
            <p className="mt-5 flex items-baseline gap-1.5">
              <span className="text-[40px] leading-none font-medium tracking-tight tabular-nums">
                {plan === "free" ? "$0" : usd(PLAN_EDITOR_MINOR[plan])}
              </span>
              <span className="text-subtle text-[13px]">
                {plan === "free" ? "forever" : "per editor / month"}
              </span>
            </p>
            <ul className="mt-6 flex flex-1 flex-col gap-2.5 text-[13px]">
              {lines.map((line) => (
                <li key={line} className="flex gap-2.5">
                  <span aria-hidden className="text-subtle">✓</span>
                  {line}
                </li>
              ))}
            </ul>
            <div className="mt-6">
              <Button href={ctaHref} variant={featured ? "primary" : "secondary"} size="md" className="w-full">
                {signedIn ? "Open workspace" : plan === "free" ? "Start free" : `Try ${PLAN_NAMES[plan]} free`}
              </Button>
              <p className="text-subtle mt-2 text-center text-[12px]">
                {plan === "free" ? "No card needed" : `${TRIAL_DAYS}-day free trial, no card needed`}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
