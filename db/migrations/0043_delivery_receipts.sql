-- Provider acceptance and actual delivery are different events. Keep both,
-- and record webhook receipts once even when the provider retries them.
ALTER TABLE delivery_outbox ADD COLUMN delivered_at timestamptz;
ALTER TABLE delivery_outbox ADD COLUMN bounced_at timestamptz;
CREATE UNIQUE INDEX delivery_provider_identity ON delivery_outbox(provider_id) WHERE provider_id IS NOT NULL;
CREATE TABLE delivery_receipts (
 id bigserial PRIMARY KEY, org_id bigint NOT NULL REFERENCES organisations(id),
 delivery_id bigint NOT NULL REFERENCES delivery_outbox(id),
 event_id text NOT NULL UNIQUE, event_type text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE delivery_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY delivery_receipts_isolation ON delivery_receipts USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT ON delivery_receipts TO crm_runtime;
GRANT USAGE,SELECT ON delivery_receipts_id_seq TO crm_runtime;
-- A signature-verified provider event has no session. Resolve only its
-- opaque provider ID; message bodies and recipients remain tenant-scoped.
CREATE FUNCTION app_delivery_identity(provider text) RETURNS TABLE(org_id bigint,id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT org_id,id FROM public.delivery_outbox WHERE provider_id=provider
$$;
REVOKE ALL ON FUNCTION app_delivery_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_delivery_identity(text) TO crm_runtime;
