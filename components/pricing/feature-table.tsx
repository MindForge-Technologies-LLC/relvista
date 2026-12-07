import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/_ui/table";
import {
  COMPARISON_SECTIONS,
  PLAN_EDITOR_MINOR,
  PLAN_NAMES,
  PLAN_ORDER,
  planIncludes,
} from "@/lib/pricing";

/**
 * Free, Standard and Premium, feature by feature. Each mark is derived from
 * FEATURE_PLAN in lib/pricing.ts — the same table the server enforces — so
 * the page cannot say a plan has something the product then refuses.
 */
const usd = (minor: number) =>
  (minor / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export default function FeatureTable() {
  return (
    <div className="border-border bg-card overflow-x-auto rounded-2xl border">
      <Table className="min-w-[640px] table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[40%]">
              <span className="sr-only">Feature</span>
            </TableHead>
            {PLAN_ORDER.map((plan) => (
              <TableHead
                key={plan}
                className={`h-auto py-3 text-center whitespace-normal ${plan === "standard" ? "bg-primary/[0.06]" : ""}`}
              >
                <span className="text-foreground block font-medium">{PLAN_NAMES[plan]}</span>
                <span className="text-subtle block text-[12px] font-normal">
                  {plan === "free" ? "$0" : `${usd(PLAN_EDITOR_MINOR[plan])} / editor / month`}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {COMPARISON_SECTIONS.map((section) => [
            <TableRow key={section.title} className="hover:bg-transparent">
              <TableCell colSpan={4} className="text-subtle pt-5 pb-2 text-[12px] font-medium tracking-wide uppercase">
                {section.title}
              </TableCell>
            </TableRow>,
            ...section.rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell className="py-2.5 text-[13px] whitespace-normal">{row.label}</TableCell>
                {PLAN_ORDER.map((plan) => {
                  const included = row.feature === null || planIncludes(plan, row.feature);
                  return (
                    <TableCell
                      key={plan}
                      className={`py-2.5 text-center text-[13px] whitespace-normal ${plan === "standard" ? "bg-primary/[0.06]" : ""}`}
                    >
                      {row.values ? (
                        row.values[plan]
                      ) : included ? (
                        <span aria-label="Included">✓</span>
                      ) : (
                        <span aria-label="Not included" className="text-subtle">–</span>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            )),
          ])}
        </TableBody>
      </Table>
    </div>
  );
}
