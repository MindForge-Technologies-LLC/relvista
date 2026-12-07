-- Reply addresses carry a dedicated, unguessable routing token; never reuse an
-- unsubscribe credential or expose a tenant ID in a public email address.
ALTER TABLE sequence_enrollments ADD COLUMN reply_token text NOT NULL DEFAULT replace(gen_random_uuid()::text,'-','');
CREATE UNIQUE INDEX sequence_reply_token ON sequence_enrollments(reply_token);
CREATE TABLE sequence_reply_receipts (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),enrollment_id bigint NOT NULL REFERENCES sequence_enrollments(id),
 provider_event_id text NOT NULL UNIQUE,received_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sequence_reply_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sequence_reply_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY sequence_reply_receipts_isolation ON sequence_reply_receipts USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT ON sequence_reply_receipts TO crm_runtime;
GRANT USAGE,SELECT ON sequence_reply_receipts_id_seq TO crm_runtime;
CREATE FUNCTION app_sequence_reply_identity(token text) RETURNS TABLE(org_id bigint,id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$ SELECT org_id,id FROM public.sequence_enrollments WHERE reply_token=token $$;
REVOKE ALL ON FUNCTION app_sequence_reply_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sequence_reply_identity(text) TO crm_runtime;
