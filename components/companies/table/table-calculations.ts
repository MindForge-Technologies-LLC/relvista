import { formatMoney, type CompanySummary } from "@/lib/companies";

/**
 * The figures under the table.
 *
 * The footer printed four cells: a company count, and then "Sum of
 * pipeline", "Avg win probality" and "Add Calculation" — three labels with a
 * plus icon, no value beside any of them, and no handler on any of them.
 * They were `div`s styled to look like controls.
 *
 * ## They are aggregates from the query now, not reductions over the page
 *
 * Each of these used to reduce the `Company[]` the browser held. That is the
 * right answer exactly while the browser holds every matching row, and
 * `listCompanies` stops at `COMPANIES_PAGE`. A workspace past that cap was
 * shown "Sum of pipeline" over its five hundred largest accounts, labelled
 * as though it were the pipeline.
 *
 * So the totals are computed in SQL over everything the filters match, and
 * these functions only format them. Which also settles the rounding: the sum
 * is taken in minor units and converted once, rather than adding up numbers
 * that had each already been rounded to whole currency.
 */

export type Calculation = {
  key: string;
  label: string;
  compute: (summary: CompanySummary, matched: number) => string;
};

/** Minor units to the whole currency this screen displays. */
function whole(minor: number) {
  return Math.round(minor / 100);
}

function money(minor: number) {
  return `$${formatMoney(whole(minor))}`;
}

export const CALCULATIONS: Calculation[] = [
  {
    key: "pipeline",
    label: "Sum of pipeline",
    compute: (summary) => money(summary.pipelineMinor),
  },
  {
    key: "winProbability",
    label: "Weighted win probability",
    /*
     * Value-weighted, like every other probability in the application. A
     * plain mean of a $500k deal at 20% and a $5k one at 90% is 55%, which
     * describes neither — and a footer that averages differently from the
     * panel above it is two numbers nobody can reconcile. The weighting
     * happens in the query; see `weightedProbability` there.
     */
    compute: (summary, matched) =>
      matched === 0 ? "—" : `${summary.weightedProbability}%`,
  },
  {
    key: "openDeals",
    label: "Open deals",
    compute: (summary) => String(summary.openDeals),
  },
  {
    key: "average",
    label: "Average pipeline",
    compute: (summary, matched) =>
      matched === 0 ? "—" : money(Math.round(summary.pipelineMinor / matched)),
  },
  {
    key: "largest",
    label: "Largest account",
    compute: (summary, matched) =>
      matched === 0 ? "—" : money(summary.largestPipelineMinor),
  },
  {
    key: "unassigned",
    label: "Without an owner",
    compute: (summary) => String(summary.unassigned),
  },
  {
    key: "quiet",
    label: "Quiet over 30 days",
    // Never touched counts as the quietest of all, which is why the query
    // tests for NULL as well as for a number of days.
    compute: (summary) => String(summary.quiet),
  },
];

/** The three the footer opens on. Any of them can be swapped for another. */
export const DEFAULT_CALCULATIONS = ["pipeline", "winProbability", "openDeals"];
