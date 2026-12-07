/**
 * Competitor list prices for the comparison table on /pricing.
 *
 * ## The rules this file is held to
 *
 * - **Only prices and pricing structure**, never feature ticks. A ✓/✗ about
 *   somebody else's product is a claim we cannot keep true as they ship, and
 *   a wrong one on a pricing page is the kind of thing that gets a company a
 *   letter from a lawyer. What we can state accurately is what they charge.
 * - **Monthly-billing list prices, USD, per seat**, because Relvista bills
 *   monthly; comparing our monthly price with their annual one would flatter
 *   us. The annual figure is published alongside so nobody can say we hid it.
 * - **Every figure names its source and the day it was checked.** Pricing
 *   pages change; `CHECKED` must move when these numbers are re-verified, and
 *   the page prints it.
 *
 * Verified 21 November 2026:
 * - HubSpot: read from hubspot.com/pricing/sales (USD) directly.
 * - Pipedrive: its pricing page refuses automated readers (403), so the
 *   figures are the ones independent pricing trackers agree on for November
 *   2026 (Forbes Advisor, Method, Markaicode, and others). Re-check by hand.
 * - Zoho: the official page served regional currency to our reader, so the
 *   USD figures are the third-party consensus (CostBench reports checking
 *   Zoho's page on 13 Nov 2026). Re-check by hand.
 */

export const COMPETITORS_CHECKED = "21 November 2026";

export type Competitor = {
  name: string;
  plan: string;
  /** Monthly billing, USD, per seat per month, in minor units. */
  seatMonthlyMinor: number;
  /** Annual billing, per seat per month — shown for fairness. */
  seatAnnualMinor: number;
  /** One-time fee required to buy this plan, minor units, or 0. */
  onboardingMinor: number;
  tiers: string;
  source: string;
};

export const COMPETITORS: Competitor[] = [
  {
    name: "HubSpot",
    plan: "Sales Hub Starter",
    seatMonthlyMinor: 2000,
    seatAnnualMinor: 700,
    onboardingMinor: 0,
    tiers: "Free, Starter, Professional, Enterprise",
    source: "https://www.hubspot.com/pricing/sales",
  },
  {
    name: "HubSpot",
    plan: "Sales Hub Professional",
    seatMonthlyMinor: 10000,
    seatAnnualMinor: 9000,
    onboardingMinor: 150000,
    tiers: "Free, Starter, Professional, Enterprise",
    source: "https://www.hubspot.com/pricing/sales",
  },
  {
    name: "Pipedrive",
    plan: "Growth",
    seatMonthlyMinor: 4900,
    seatAnnualMinor: 3900,
    onboardingMinor: 0,
    tiers: "Lite, Growth, Premium, Ultimate",
    source: "https://www.pipedrive.com/en/pricing",
  },
  {
    name: "Zoho CRM",
    plan: "Professional",
    seatMonthlyMinor: 3500,
    seatAnnualMinor: 2300,
    onboardingMinor: 0,
    tiers: "Free, Standard, Professional, Enterprise, Ultimate",
    source: "https://www.zoho.com/crm/zohocrm-pricing.html",
  },
];

/** Team sizes shown as rows. Everyone edits; viewers would be free in Relvista. */
export const COMPARISON_TEAM_SIZES = [3, 5, 10] as const;
