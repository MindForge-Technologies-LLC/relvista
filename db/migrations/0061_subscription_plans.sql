-- Plans: Free, Standard and Premium (25 November 2026).
--
-- Until now there was one paid plan, so a subscription row needed no word for
-- which one it was. Now a subscription is to Standard or Premium, and the
-- product decides what a workspace may use from it.
--
-- ## Why a column, and why it is Stripe's
--
-- The plan is read from the subscription's price at Stripe by the webhook
-- reconciliation (lib/stripe-reconciliation.ts) and copied here, the same way
-- `status` and `seats` are: a cache for rendering and for refusing a write
-- quickly, corrected by the next webhook. Nothing in the application chooses
-- it, so it cannot drift from what is being charged.
--
-- NULL means no paid plan is known (no subscription yet, or one created before
-- this migration). A workspace without an active subscription is on Free
-- whatever this says; lib/db/billing.ts decides that.
--
-- Free has no row value: it is the absence of a paid subscription, as the
-- trial was the absence of any row (0023).
--
-- Additive: the live build keeps serving against it.

ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan text;

ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_known;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_plan_known
  CHECK (plan IS NULL OR plan IN ('standard', 'premium'));

COMMENT ON COLUMN subscriptions.plan IS
  'The paid plan Stripe is charging for (standard | premium), copied by the webhook reconciliation. NULL: none known.';
