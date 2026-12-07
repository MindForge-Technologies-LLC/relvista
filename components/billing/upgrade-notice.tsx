import Link from "next/link";
import { billingFor, featureMessage, hasFeature } from "@/lib/db/billing";
import { FEATURE_NAMES, FEATURE_PLAN, PLAN_NAMES, type Feature } from "@/lib/pricing";

/**
 * What a page shows instead of a feature the workspace's plan does not
 * include. The page decides by asking the server (`planGate`), and every
 * action behind the page asks again, so this is the explanation, not the
 * lock. Data made while the workspace had the feature is kept and comes
 * back with the plan.
 */
export function UpgradeNotice({ feature }: { feature: Feature }) {
  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-10">
      <div className="border-border bg-card mx-auto max-w-xl rounded-lg border p-6">
        <p className="text-subtle text-[12px] font-medium tracking-wide uppercase">
          {PLAN_NAMES[FEATURE_PLAN[feature]]} plan
        </p>
        <h2 className="mt-2 text-[17px] font-medium">{FEATURE_NAMES[feature]}</h2>
        <p className="text-subtle mt-2 text-[13px] leading-relaxed">
          {featureMessage(feature)} Anything made with it before is kept and comes back when the workspace is on
          that plan.
        </p>
        <div className="mt-5 flex gap-4 text-[13px]">
          <Link href="/billing" className="underline underline-offset-4">
            Review billing
          </Link>
          <Link href="/pricing" className="text-subtle hover:text-foreground underline underline-offset-4">
            Compare the plans
          </Link>
        </div>
      </div>
    </section>
  );
}

/** The notice when the plan lacks the feature, or null to render the page. */
export async function planGate(orgId: number, feature: Feature) {
  return hasFeature(await billingFor(orgId), feature) ? null : <UpgradeNotice feature={feature} />;
}
