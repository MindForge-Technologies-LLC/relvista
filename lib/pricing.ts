/*
 * The plans, as sold: Free, Standard and Premium (25 November 2026; before
 * that there was one $49 workspace plan).
 *
 * Checkout charges PLAN_EDITOR_MINOR[plan] per editor per month. The landing
 * page, /pricing, the billing page, the terms, lib/seo.ts and llms.txt all
 * read these constants, so the advertised figure and the charged one cannot
 * drift. (Until 29 November 2026 seo.ts and llms.txt typed "$15" and "$29"
 * by hand and agreed with this file only by luck.) The
 * Stripe prices themselves (STRIPE_STANDARD_PRICE_ID, STRIPE_PREMIUM_PRICE_ID)
 * must be created at the same amounts; lib/stripe.ts refuses to sell when
 * they are not.
 *
 * What each plan may use is FEATURE_PLAN below. It is enforced on the server
 * (lib/db/billing.ts `featureError`, the pages' PlanGate, the scheduled jobs
 * and the public API); the comparison table only describes it.
 */

export type PlanId = "free" | "standard" | "premium";
export type PaidPlan = Exclude<PlanId, "free">;

export const PLAN_ORDER: PlanId[] = ["free", "standard", "premium"];
export const PAID_PLANS: PaidPlan[] = ["standard", "premium"];

export const PLAN_NAMES: Record<PlanId, string> = {
  free: "Free",
  standard: "Standard",
  premium: "Premium",
};

/** Price per editor per month, in US cents. Viewers are free on every plan. */
export const PLAN_EDITOR_MINOR: Record<PaidPlan, number> = {
  standard: 1500,
  premium: 2900,
};

/** Free is for small teams: at most this many editors (viewers unlimited). */
export const FREE_EDITOR_LIMIT = 3;

/**
 * Length of the Premium trial every new workspace gets. It lives here, not in
 * lib/db/billing.ts (which re-exports it), so public copy such as lib/seo.ts
 * can quote it without importing the server-only database code.
 */
export const TRIAL_DAYS = 14;

/** "$15" for 1500. Plans are priced in whole dollars; cents shown if not. */
export function usd(minor: number) {
  const dollars = minor / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;
}

export const PLAN_SUMMARY: Record<PlanId, string> = {
  free: "The whole core CRM for a small team, free for good.",
  standard: "Reporting, forms, email logging and team planning for a growing sales team.",
  premium: "Automation, sequences and the API for teams that run sales as a process.",
};

/**
 * Features that are not on every plan, and the lowest plan that includes
 * each. Anything not listed here is on Free.
 */
export type Feature =
  | "reports"
  | "savedReports"
  | "customFields"
  | "leadForms"
  | "emailLogging"
  | "teams"
  | "automations"
  | "sequences"
  | "api"
  | "auditLog";

export const FEATURE_PLAN: Record<Feature, PaidPlan> = {
  reports: "standard",
  savedReports: "standard",
  customFields: "standard",
  leadForms: "standard",
  emailLogging: "standard",
  teams: "standard",
  automations: "premium",
  sequences: "premium",
  api: "premium",
  auditLog: "premium",
};

export const FEATURE_NAMES: Record<Feature, string> = {
  reports: "Forecast and reports",
  savedReports: "Saved reports",
  customFields: "Custom fields",
  leadForms: "Lead forms",
  emailLogging: "Email and calendar sync",
  teams: "Teams and sprints",
  automations: "Automations",
  sequences: "Email sequences",
  api: "The API and webhooks",
  auditLog: "The audit log",
};

const RANK: Record<PlanId, number> = { free: 0, standard: 1, premium: 2 };

export function planIncludes(plan: PlanId, feature: Feature) {
  return RANK[plan] >= RANK[FEATURE_PLAN[feature]];
}

/** Monthly price for a number of editors on a plan, in minor units. */
export function monthlyMinor(plan: PlanId, editors: number) {
  if (plan === "free") return 0;
  return PLAN_EDITOR_MINOR[plan] * Math.max(1, Math.floor(editors));
}

/** Editors a plan allows, or null for no limit. */
export function editorLimit(plan: PlanId): number | null {
  return plan === "free" ? FREE_EDITOR_LIMIT : null;
}

/**
 * The Stripe `trial_end` (unix seconds) that carries the rest of the free
 * trial into a new subscription, or null when too little is left for Stripe
 * to accept (it needs at least 48 hours).
 */
export function trialCarryOver(trialEndsAt: string, now = Date.now()) {
  const end = Date.parse(trialEndsAt);
  return Number.isFinite(end) && end - now >= 48 * 3600 * 1000
    ? Math.floor(end / 1000)
    : null;
}

/**
 * The comparison table: every row is a shipped feature (see llms.txt for the
 * matching "what it does" list). Add nothing here that is not in the product,
 * and keep the plan marks in step with FEATURE_PLAN — tests/billing/plans
 * checks that they agree.
 */
export type ComparisonRow = {
  label: string;
  /** A feature key when the row is gated; null when every plan has it. */
  feature: Feature | null;
  /** Shown instead of ✓ / – when the plans differ by amount, not presence. */
  values?: Record<PlanId, string>;
};

export const COMPARISON_SECTIONS: { title: string; rows: ComparisonRow[] }[] = [
  {
    title: "Seats",
    rows: [
      {
        label: "Editors (owners, admins, members)",
        feature: null,
        values: { free: `Up to ${FREE_EDITOR_LIMIT}`, standard: "Unlimited", premium: "Unlimited" },
      },
      {
        label: "Viewers (read only)",
        feature: null,
        values: { free: "Unlimited, free", standard: "Unlimited, free", premium: "Unlimited, free" },
      },
    ],
  },
  {
    title: "Core CRM",
    rows: [
      { label: "Accounts, contacts and deal pipelines", feature: null },
      { label: "Tasks, calendar and reminders", feature: null },
      { label: "Saved views and favorites", feature: null },
      { label: "Lead inbox", feature: null },
      { label: "Bulk edits and merging", feature: null },
      { label: "CSV import and full export", feature: null },
    ],
  },
  {
    title: "Growing a team",
    rows: [
      { label: "Forecast, slipping-deal and win/loss reports", feature: "reports" },
      { label: "Saved reports with scheduled email", feature: "savedReports" },
      { label: "Custom fields", feature: "customFields" },
      { label: "Lead forms", feature: "leadForms" },
      { label: "Microsoft 365 mail and calendar sync, BCC email logging", feature: "emailLogging" },
      { label: "Teams and sprints", feature: "teams" },
    ],
  },
  {
    title: "Running sales as a process",
    rows: [
      { label: "Automations", feature: "automations" },
      { label: "Email sequences with consent and unsubscribe", feature: "sequences" },
      { label: "API, webhooks and Slack summaries", feature: "api" },
      { label: "Audit log", feature: "auditLog" },
    ],
  },
];
