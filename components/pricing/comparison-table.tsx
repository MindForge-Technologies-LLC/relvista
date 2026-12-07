import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/_ui/table";
import {
  COMPARISON_TEAM_SIZES,
  COMPETITORS,
  COMPETITORS_CHECKED,
} from "@/lib/competitors";
import { FREE_EDITOR_LIMIT, PLAN_EDITOR_MINOR, monthlyMinor } from "@/lib/pricing";

/**
 * "What would this team pay each month?" against the CRMs people compare us
 * with. Relvista's column is the Standard plan, from `monthlyMinor`, the same
 * arithmetic Checkout charges, so it cannot disagree with it. The others are
 * the dated list prices in lib/competitors.ts — prices only, no feature
 * claims about other products (that file says why).
 */
const usd = (minor: number) =>
  (minor / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });

export default function ComparisonTable() {
  return (
    <div className="flex flex-col gap-4">
      <div className="border-border overflow-x-auto rounded-2xl border">
        <Table className="min-w-[720px] table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Monthly cost</TableHead>
              <TableHead className="bg-primary/[0.06] text-foreground h-auto py-2 whitespace-normal">
                <span className="block font-medium">Relvista</span>
                <span className="text-subtle block text-[12px] font-normal">Standard</span>
              </TableHead>
              {COMPETITORS.map((c) => (
                <TableHead key={c.name + c.plan} className="h-auto py-2 whitespace-normal">
                  <span className="text-foreground block font-medium">{c.name}</span>
                  <span className="text-subtle block text-[12px] font-normal">{c.plan}</span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="text-subtle py-3 align-top whitespace-normal">How you are charged</TableCell>
              <TableCell className="bg-primary/[0.06] py-3 align-top text-[13px] whitespace-normal">
                Per editor, {usd(PLAN_EDITOR_MINOR.standard)} a month; viewers free. Free plan for
                up to {FREE_EDITOR_LIMIT} editors
              </TableCell>
              {COMPETITORS.map((c) => (
                <TableCell key={c.name + c.plan} className="py-3 align-top text-[13px] whitespace-normal">
                  Per user, {usd(c.seatMonthlyMinor)} a month
                  {c.onboardingMinor > 0 && (
                    <span className="text-subtle block">
                      plus {usd(c.onboardingMinor)} one-time onboarding
                    </span>
                  )}
                </TableCell>
              ))}
            </TableRow>
            {COMPARISON_TEAM_SIZES.map((n) => (
              <TableRow key={n}>
                <TableCell className="text-subtle">Team of {n}</TableCell>
                <TableCell className="bg-primary/[0.06] text-foreground font-medium tabular-nums">
                  {usd(monthlyMinor("standard", n))}
                </TableCell>
                {COMPETITORS.map((c) => (
                  <TableCell key={c.name + c.plan} className="tabular-nums">
                    {usd(c.seatMonthlyMinor * n)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            <TableRow>
              <TableCell className="text-subtle py-3 align-top whitespace-normal">Billed annually instead</TableCell>
              <TableCell className="bg-primary/[0.06] py-3 align-top text-[13px] whitespace-normal">Monthly only, cancel any time</TableCell>
              {COMPETITORS.map((c) => (
                <TableCell key={c.name + c.plan} className="py-3 align-top text-[13px] whitespace-normal tabular-nums">
                  {usd(c.seatAnnualMinor)} per user a month
                </TableCell>
              ))}
            </TableRow>
            <TableRow>
              <TableCell className="text-subtle py-3 align-top whitespace-normal">Plans to choose between</TableCell>
              <TableCell className="bg-primary/[0.06] py-3 align-top text-[13px] whitespace-normal">
                Three: Free, Standard and Premium
              </TableCell>
              {COMPETITORS.map((c) => (
                <TableCell key={c.name + c.plan} className="py-3 align-top text-[13px] whitespace-normal">
                  {c.tiers}
                </TableCell>
              ))}
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <p className="text-subtle text-[12px] leading-relaxed">
        US list prices in dollars, before tax, checked {COMPETITORS_CHECKED}. Relvista is shown
        on Standard ({usd(PLAN_EDITOR_MINOR.standard)} per editor a month, viewers free); the other
        columns are per user on monthly billing, with the annual-billing rate shown for
        comparison. Plans differ in what they include, and other vendors change their prices,
        so check their pages before deciding:{" "}
        {[...new Map(COMPETITORS.map((c) => [c.name, c.source])).entries()].map(
          ([name, href], i, all) => (
            <span key={name}>
              <a href={href} rel="noopener nofollow" target="_blank">
                {name}
              </a>
              {i < all.length - 1 ? ", " : "."}
            </span>
          ),
        )}{" "}
        HubSpot, Pipedrive and Zoho are trademarks of their owners; Relvista is not affiliated
        with them.
      </p>
    </div>
  );
}
