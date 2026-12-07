/**
 * First-run onboarding: the vocabulary shared by the welcome flow, the
 * server actions that record it, and the getting-started checklist.
 *
 * ## Where the "has this person onboarded" answer lives
 *
 * On the Clerk user, in `publicMetadata.onboarding`, not in Postgres.
 *
 * - It describes a person, not a workspace's data, so it has no `org_id` and
 *   would be the one table in the schema outside row-level security.
 * - `currentDbUser` already fetches the Clerk user on every signed-in
 *   request, so reading it costs nothing; a column would cost a query.
 * - `publicMetadata` is writable only by the server (Clerk's backend API),
 *   never by the browser, so a user cannot mark themselves onboarded from
 *   devtools — not that it would matter much if they could.
 *
 * What it must never hold is progress. Whether somebody has added a company
 * or a deal is answered from the rows (`lib/db/onboarding.ts`), because a
 * stored "step 3 done" flag drifts the moment the company is archived
 * (AGENTS.md rule 7).
 */

export const ONBOARDING_GOALS = [
  {
    key: "deals",
    label: "Close more deals",
    detail: "A pipeline board you can drag deals across",
    href: "/deals",
  },
  {
    key: "forecast",
    label: "Forecast with confidence",
    detail: "Weighted pipeline and slipping deals, from real data",
    href: "/forecast",
  },
  {
    key: "followups",
    label: "Never miss a follow-up",
    detail: "Tasks, reminders and a weekly review",
    href: "/tasks",
  },
  {
    key: "leads",
    label: "Capture and qualify leads",
    detail: "Hosted lead forms feeding one inbox",
    href: "/leads",
  },
] as const;

export const ONBOARDING_ROLES = [
  { key: "founder", label: "Founder" },
  { key: "rep", label: "Sales rep" },
  { key: "lead", label: "Sales lead" },
  { key: "ops", label: "RevOps / admin" },
] as const;

export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number]["key"];
export type OnboardingRole = (typeof ONBOARDING_ROLES)[number]["key"];

export type OnboardingState = {
  completedAt: string | null;
  goal: OnboardingGoal | null;
  role: OnboardingRole | null;
  checklistDismissedAt: string | null;
};

export function isGoal(value: unknown): value is OnboardingGoal {
  return ONBOARDING_GOALS.some((g) => g.key === value);
}

export function isRole(value: unknown): value is OnboardingRole {
  return ONBOARDING_ROLES.some((r) => r.key === value);
}

/** Parse whatever is in Clerk metadata; anything unexpected reads as unset. */
export function readOnboarding(metadata: unknown): OnboardingState {
  const raw =
    metadata && typeof metadata === "object"
      ? (metadata as Record<string, unknown>).onboarding
      : null;
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const date = (v: unknown) =>
    typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null;
  return {
    completedAt: date(o.completedAt),
    goal: isGoal(o.goal) ? o.goal : null,
    role: isRole(o.role) ? o.role : null,
    checklistDismissedAt: date(o.checklistDismissedAt),
  };
}

/** The checklist, in the order it is shown. `done` comes from the database. */
export const CHECKLIST = [
  {
    key: "company",
    title: "Add your first account",
    detail: "The company you are selling to. Import a CSV from the same screen.",
    href: "/companies",
  },
  {
    key: "deal",
    title: "Open a deal",
    detail: "Put a value on it and drop it in a stage on the board.",
    href: "/deals",
  },
  {
    key: "task",
    title: "Plan a follow-up",
    detail: "A task with a due date, so the next step cannot slip.",
    href: "/tasks",
  },
  {
    key: "target",
    title: "Set a forecast target",
    detail: "See weighted pipeline against what you need this period.",
    href: "/forecast",
  },
  {
    key: "team",
    title: "Invite a teammate",
    detail: "Editors, or viewers for free.",
    href: "/invite",
  },
] as const;

export type ChecklistKey = (typeof CHECKLIST)[number]["key"];
export type ChecklistProgress = Record<ChecklistKey, boolean>;
