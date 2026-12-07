-- A receipt is written atomically with the reconciled subscription. Failed
-- fetches roll back both, so Stripe can retry rather than losing the event.
CREATE TABLE billing_events (
  org_id bigint NOT NULL REFERENCES organisations(id),
  event_id text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, event_id)
);
ALTER TABLE billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_events FORCE ROW LEVEL SECURITY;
CREATE POLICY billing_events_isolation ON billing_events
  USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id());
GRANT SELECT, INSERT ON billing_events TO crm_runtime;

-- A verified webhook has a Stripe customer id but no session/tenant scope.
CREATE FUNCTION app_billing_org(p_customer_id text) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$ SELECT org_id FROM subscriptions WHERE stripe_customer_id = p_customer_id $$;
REVOKE ALL ON FUNCTION app_billing_org(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_billing_org(text) TO crm_runtime;
