import "server-only";
import { unscoped, withOrg } from "@/lib/db/client";
import { selfHosted } from "@/lib/self-hosted";
import {
  FEATURE_NAMES,
  FEATURE_PLAN,
  FREE_EDITOR_LIMIT,
  PLAN_NAMES,
  editorLimit,
  planIncludes,
  type Feature,
  type PaidPlan,
  type PlanId,
  TRIAL_DAYS,
} from "@/lib/pricing";

/**
 * What this organisation is entitled to, and why.
 *
 * ## The trial is derived, not stored
 *
 * Every organisation gets fourteen days from the moment it was created, and
 * that moment is already a column. So a trialling organisation has no
 * `subscriptions` row at all and nothing had to be backfilled when billing
 * arrived — the schema already knew.
 *
 * ## Plans (since 25 November 2026)
 *
 * A trial runs on Premium. A paid subscription is on the plan Stripe charges
 * for (`subscriptions.plan`). Everything else — a trial that ended, a
 * subscription that ended — is Free, which stays writable for up to
 * FREE_EDITOR_LIMIT editors. A Free workspace with more editors than that is
 * read-only until editors are made viewers or removed, or it subscribes.
 * Before plans existed an ended trial was simply read-only.
 *
 * ## Stripe is the source of truth
 *
 * The row is a cache written by the webhook, kept so a page render and a
 * refused write do not need a network call to Stripe. Where the two
 * disagree, Stripe is right and the next webhook corrects us. Nothing here
 * decides what somebody owes.
 */

// Defined in lib/pricing.ts so public pages can quote it; re-exported for
// the billing code that has always imported it from here.
export { TRIAL_DAYS };

export type BillingState =
  | "trialing"
  | "trial-expired"
  | "active"
  | "past-due"
  | "canceled";

export type Billing = {
  state: BillingState;
  /** The plan in force: Premium while trialing, the paid plan while
   * subscribed, Free otherwise. */
  plan: PlanId;
  /** Editors the plan allows, or null for no limit. */
  editorLimit: number | null;
  /** More editors than the plan allows (Free only); writes are refused. */
  overEditorLimit: boolean;
  /** Whole days left in the trial, or null when there is no trial running. */
  trialDaysLeft: number | null;
  /** When the free trial ends (ISO), whatever the state — it is derived. */
  trialEndsAt: string;
  /** Seats actually in use: live memberships. This is what is owed for. */
  seats: number;
  /** Seats as last reported to Stripe. Differs from `seats` only during drift. */
  reportedSeats: number;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /**
   * Whether the organisation may still write.
   *
   * Every plan writes. The one exception is Free with more editors than it
   * allows, which is read-only until the team fits or subscribes: that is
   * where a trial or a subscription ending with a larger team lands.
   *
   * `past-due` is deliberately writable: a card that expired is somebody's
   * admin problem, and locking a sales team out of their pipeline over it
   * loses the customer rather than collecting the money. Stripe's dunning
   * handles the chasing.
   */
  writable: boolean;
};

/**
 * The plan in force for a state. A subscription row whose plan is unknown
 * (none existed before 0061 was applied; Stripe had no subscriptions then)
 * is treated as Premium, the plan the old single plan matched.
 */
export function planFor(state: BillingState, paidPlan: PaidPlan | null): PlanId {
  if (state === "trialing") return "premium";
  if (state === "active" || state === "past-due") return paidPlan ?? "premium";
  return "free";
}

export async function billingFor(orgId: number): Promise<Billing> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      created_at: Date;
      seats: string;
      sub_status: string | null;
      sub_seats: number | null;
      sub_plan: PaidPlan | null;
      customer_id: string | null;
      subscription_id: string | null;
      period_end: Date | null;
      cancel_at_end: boolean | null;
      trial_days_left: number | null;
      trial_ends_at: Date;
    }>(
      `SELECT o.created_at,
              (SELECT count(*) FROM memberships m
                WHERE m.org_id = o.id AND m.deleted_at IS NULL AND m.role <> 'viewer') AS seats,
              s.status                 AS sub_status,
              s.seats                  AS sub_seats,
              s.plan                   AS sub_plan,
              s.stripe_customer_id     AS customer_id,
              s.stripe_subscription_id AS subscription_id,
              s.current_period_end     AS period_end,
              s.cancel_at_period_end   AS cancel_at_end,
              /*
               * Ceiling, so the last partial day still reads as "1 day left"
               * rather than "0" while the trial is genuinely still running.
               */
              ceil(extract(epoch FROM
                (o.created_at + make_interval(days => $1::int)) - now()
              ) / 86400)::int AS trial_days_left,
              o.created_at + make_interval(days => $1::int) AS trial_ends_at
         FROM organisations o
         LEFT JOIN subscriptions s ON s.org_id = o.id
        WHERE o.id = $2::bigint`,
      [TRIAL_DAYS, orgId],
    );

    const row = rows[0];
    // The scope is this organisation, so a miss means it is not ours.
    if (!row) {
      return {
        state: "canceled",
        plan: "free",
        editorLimit: FREE_EDITOR_LIMIT,
        overEditorLimit: false,
        trialDaysLeft: null,
        trialEndsAt: new Date(0).toISOString(),
        seats: 0,
        reportedSeats: 0,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        writable: false,
      };
    }

    // Self-hosted installs (RELVISTA_SELF_HOSTED=true) have no plans: every feature, no editor limit, never
    // read-only. The flag is explicit on purpose: a cloud deploy that merely lost its Stripe keys must not
    // turn into "everything free" for every workspace.
    if (selfHosted()) {
      return {
        state: "active",
        plan: "premium",
        editorLimit: null,
        overEditorLimit: false,
        trialDaysLeft: null,
        trialEndsAt: row.trial_ends_at.toISOString(),
        seats: Number(row.seats),
        reportedSeats: 0,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        writable: true,
      };
    }

    const daysLeft = row.trial_days_left ?? 0;
    const state = subscriptionState(row.sub_status, daysLeft);
    const plan = planFor(state, row.sub_plan);
    const limit = editorLimit(plan);
    const seats = Number(row.seats);
    const overEditorLimit = limit !== null && seats > limit;

    return {
      state,
      plan,
      editorLimit: limit,
      overEditorLimit,
      trialDaysLeft: state === "trialing" ? Math.max(0, daysLeft) : null,
      trialEndsAt: row.trial_ends_at.toISOString(),
      seats,
      reportedSeats: row.sub_seats ?? 0,
      stripeCustomerId: row.customer_id,
      stripeSubscriptionId: row.subscription_id,
      currentPeriodEnd: row.period_end ? row.period_end.toISOString() : null,
      cancelAtPeriodEnd: row.cancel_at_end ?? false,
      /*
       * Every plan writes; Free only within its editor limit. `past-due`
       * stays writable on its paid plan (see `writable` above).
       */
      writable: !overEditorLimit,
    };
  });
}

/**
 * Stripe's vocabulary, mapped to the five states this product acts on.
 *
 * Stored verbatim in the column and narrowed here rather than the other way
 * round: Stripe adds statuses, and a database that only knows the ones that
 * existed when it was written cannot record what actually happened.
 */
export function subscriptionState(
  status: string | null,
  trialDaysLeft: number,
): BillingState {
  // A customer or abandoned checkout is not a paid subscription and must
  // not consume the remaining trial. A real cancellation stays canceled.
  if (
    status === null ||
    status === "incomplete" ||
    status === "incomplete_expired"
  ) {
    return trialDaysLeft > 0 ? "trialing" : "trial-expired";
  }

  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "past-due";
    default:
      // canceled, incomplete, incomplete_expired, paused, and anything
      // Stripe introduces later. Refusing writes is the safe side of an
      // unknown status.
      return "canceled";
  }
}

/**
 * Remembering the Stripe customer we just created for this organisation.
 *
 * Written before the person is sent to Checkout, not after they pay: the
 * customer exists at Stripe from that moment, and a customer we have
 * forgotten is one whose webhooks we cannot attribute to anybody.
 */
export async function recordStripeCustomer(
  orgId: number,
  customerId: string,
): Promise<string> {
  return withOrg(orgId, async (tx) => {
    await tx.query(
      `INSERT INTO subscriptions (org_id, stripe_customer_id, status)
       VALUES ($1, $2, 'incomplete')
       ON CONFLICT (org_id) DO NOTHING`,
      [orgId, customerId],
    );
    const { rows } = await tx.query<{ stripe_customer_id: string }>(
      "SELECT stripe_customer_id FROM subscriptions WHERE org_id = $1",
      [orgId],
    );
    return rows[0]!.stripe_customer_id;
  });
}

/** Reads remain available, including export and billing recovery. */
export async function billingWriteError(orgId: number): Promise<string | null> {
  return (await billingFor(orgId)).writable ? null : READ_ONLY_MESSAGE;
}

export const READ_ONLY_MESSAGE = `This workspace is read-only: the Free plan allows ${FREE_EDITOR_LIMIT} editors. Make extra editors viewers in Settings, or ask an owner to upgrade in Billing.`;

/** Whether the workspace's plan includes a feature. */
export function hasFeature(billing: Pick<Billing, "plan">, feature: Feature) {
  return planIncludes(billing.plan, feature);
}

export function featureMessage(feature: Feature) {
  return `${FEATURE_NAMES[feature]} ${feature === "emailLogging" || feature === "auditLog" ? "is" : "are"} part of the ${PLAN_NAMES[FEATURE_PLAN[feature]]} plan. An owner can upgrade in Billing.`;
}

/**
 * The refusal for a feature the plan does not include, or null when it does.
 * Checked on the server before every write and read that belongs to a paid
 * feature; hiding a link is not the gate.
 */
export async function featureError(orgId: number, feature: Feature): Promise<string | null> {
  return hasFeature(await billingFor(orgId), feature) ? null : featureMessage(feature);
}

/**
 * Whether one more editor fits the plan. Inviting or promoting somebody to
 * an editing role on Free is refused at the limit; viewers always fit.
 */
export async function editorSeatError(orgId: number): Promise<string | null> {
  const billing = await billingFor(orgId);
  if (billing.editorLimit === null) return null;
  // Open invitations to an editing role are counted too, so three of them
  // sent at once cannot take a Free workspace past its limit on acceptance.
  const pending = await withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ n: string }>(
      `SELECT count(*) AS n FROM invitations
        WHERE role <> 'viewer' AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
    );
    return Number(rows[0]!.n);
  });
  if (billing.seats + pending < billing.editorLimit) return null;
  return `The Free plan includes ${billing.editorLimit} editors, counting open invitations. Add this person as a viewer, or ask an owner to upgrade in Billing.`;
}

/** Seats owed for: live memberships, which is what Stripe is told. */
export async function seatCount(orgId: number): Promise<number> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ seats: string }>(
      `SELECT count(*) AS seats FROM memberships WHERE deleted_at IS NULL AND role <> 'viewer'`,
    );
    return Number(rows[0]!.seats);
  });
}

export type SubscriptionEvent = {
  customerId: string;
  /** The paid plan the subscription's price belongs to, when known. */
  plan?: PaidPlan | null;
  subscriptionId: string | null;
  status: string;
  seats: number | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean | null;
};

/**
 * Applying what Stripe just told us.
 *
 * Unscoped, through a function written for this one question: a webhook
 * carries a customer id and nothing this database recognises as a tenant,
 * so an ordinary read would match no rows. The function can only update the
 * row already holding that customer id — it cannot create an organisation
 * or move a subscription between them.
 *
 * Returns the organisation it touched, or null when the customer is not
 * ours, which the caller treats as "nothing to do" rather than an error.
 */
export async function applySubscriptionEvent(
  event: SubscriptionEvent,
): Promise<number | null> {
  const rows = await unscoped.applySubscriptionEvent(event);
  const orgId = rows[0]?.app_apply_subscription_event ?? null;
  return orgId === null ? null : Number(orgId);
}
