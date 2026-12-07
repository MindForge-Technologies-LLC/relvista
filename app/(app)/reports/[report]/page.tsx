import { planGate } from "@/components/billing/upgrade-notice";
import { notFound } from "next/navigation";
import DealsAtRisk from "@/components/reports/deals-at-risk";
import WinLoss from "@/components/reports/win-loss";
import SlippingDeals from "@/components/reports/slipping-deals";
import { slippingDeals } from "@/lib/db/slippage";
import { requireContext } from "@/lib/auth/context";
import { dealsAtRisk, winLoss } from "@/lib/db/reports";

/** Built-in reports are computed from tenant rows. Unknown slugs are 404s. */
const REPORTS = ["at-risk", "win-loss", "slipping"] as const;

type Slug = (typeof REPORTS)[number];

function isReport(value: string): value is Slug {
  return (REPORTS as readonly string[]).includes(value);
}

export default async function ReportPage({
  params,
}: {
  params: Promise<{ report: string }>;
}) {
  const { report } = await params;
  if (!isReport(report)) notFound();

  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "reports");
  if (locked) return locked;

  return (
    <section className="min-h-0 flex-1 overflow-auto px-6 py-8">
      <div className="mx-auto max-w-4xl">
        {report === "at-risk" ? (
          <DealsAtRisk report={await dealsAtRisk(context.org.id)} />
        ) : report === "slipping" ? (
          <SlippingDeals report={await slippingDeals(context.org.id)} />
        ) : (
          <WinLoss report={await winLoss(context.org.id)} />
        )}
      </div>
    </section>
  );
}
