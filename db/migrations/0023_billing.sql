-- Billing: what this organisation is paying for, and until when.
--
-- ## Why a trial needs no row
--
-- Every organisation gets fourteen days from the moment it was created. That
-- is already recorded — `organisations.created_at` — so a trialling
-- organisation has no row here at all, and the first write happens when
-- somebody actually subscribes.
--
-- The alternative is inserting a trial row in `app_create_first_organisation`
-- and backfilling every existing organisation, which is two more things that
-- can be wrong about a fact the schema already knows.
--
-- ## Why the figures are Stripe's, not ours
--
-- `status`, `current_period_end` and `seats` are copies of what Stripe
-- decided, written by the webhook. They are a cache for rendering and for
-- refusing a write quickly — never the source of truth. When this table and
-- Stripe disagree, Stripe is right and the next webhook corrects us. That is
-- also why there is no "amount" column: a price that is duplicated here is a
-- price that can be wrong on an invoice.
--
-- ## Seats are counted, not stored
--
-- The number of seats owed is `memberships` with no `deleted_at`, which is a
-- count anybody can run. `seats` here is what was last reported to Stripe, so
-- the two can be compared — that difference is the bug this column exists to
-- make visible.

CREATE TABLE IF NOT EXISTS subscriptions (
  id                     bigserial PRIMARY KEY,
  org_id                 bigint      NOT NULL REFERENCES organisations(id),
  /*
   * Stripe's ids. The customer outlives any one subscription — somebody who
   * cancels and comes back is the same customer — which is why they are
   * separate columns and why the customer is not null once it exists.
   */
  stripe_customer_id     text        NOT NULL,
  stripe_subscription_id text,
  -- Stripe's own vocabulary, stored verbatim rather than mapped to ours:
  -- trialing | active | past_due | canceled | incomplete | incomplete_expired | unpaid | paused
  status                 text        NOT NULL,
  -- Seats as last reported to Stripe, for comparison against the real count.
  seats                  integer     NOT NULL DEFAULT 0,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean     NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

/*
 * One per organisation. Not a UNIQUE constraint on the column because the
 * webhook upserts on it and needs a named target to conflict against.
 */
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_org_idx
  ON subscriptions (org_id);

/*
 * The webhook arrives knowing only Stripe's ids and has no tenant scope to
 * set until it has found the organisation, so this lookup is what a
 * SECURITY DEFINER function below uses to find it.
 */
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_customer_idx
  ON subscriptions (stripe_customer_id);

ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_seats_sane;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_seats_sane
  CHECK (seats >= 0 AND seats <= 10000);

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscriptions_isolation ON subscriptions;
CREATE POLICY subscriptions_isolation ON subscriptions
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON subscriptions TO crm_app;
GRANT USAGE, SELECT ON subscriptions_id_seq TO crm_app;

--------------------------------------------------------------------------------
-- The webhook's way in
--------------------------------------------------------------------------------

/*
 * A Stripe webhook carries a customer id and nothing else this database
 * recognises. There is no session and therefore no tenant scope, so an
 * ordinary read would match no rows — the same situation `app_resolve_clerk_user`
 * is in, and the same answer: one function written for the one question.
 *
 * It is deliberately narrow. It takes a customer id and the fields Stripe
 * just told us about, and it can only ever update the single row already
 * carrying that customer id. It cannot create an organisation, cannot move a
 * subscription between organisations, and returns the org id so the caller
 * can log what it touched.
 */
CREATE OR REPLACE FUNCTION app_apply_subscription_event(
  p_customer_id     text,
  p_subscription_id text,
  p_status          text,
  p_seats           integer,
  p_period_end      timestamptz,
  p_cancel_at_end   boolean
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_org bigint;
BEGIN
  UPDATE subscriptions
     SET stripe_subscription_id = coalesce(p_subscription_id, stripe_subscription_id),
         status                 = p_status,
         seats                  = coalesce(p_seats, seats),
         current_period_end     = coalesce(p_period_end, current_period_end),
         cancel_at_period_end   = coalesce(p_cancel_at_end, cancel_at_period_end),
         updated_at             = now()
   WHERE stripe_customer_id = p_customer_id
  RETURNING org_id INTO v_org;

  -- Null when the customer is not one of ours. The caller answers 200 to
  -- Stripe anyway: retrying a webhook we will never recognise helps nobody.
  RETURN v_org;
END
$fn$;

REVOKE ALL ON FUNCTION app_apply_subscription_event(text, text, text, integer, timestamptz, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_apply_subscription_event(text, text, text, integer, timestamptz, boolean) TO crm_app;

COMMENT ON TABLE subscriptions IS
  'A cache of what Stripe decided for this organisation. Stripe is the source of truth; the webhook corrects this.';
COMMENT ON COLUMN subscriptions.seats IS
  'Seats as last reported to Stripe. Compare against the live membership count to see drift.';
