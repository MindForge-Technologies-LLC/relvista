-- Existing keys retain their original least-privilege lead-intake capability.
ALTER TABLE api_keys ADD COLUMN scopes text[] NOT NULL DEFAULT ARRAY['leads:write'];
ALTER TABLE api_keys ADD CONSTRAINT api_key_scopes_allowed CHECK(scopes <@ ARRAY['leads:write','crm:read','crm:write']::text[] AND cardinality(scopes)>0);
CREATE TABLE api_mutation_receipts (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),key_id bigint NOT NULL REFERENCES api_keys(id),
 request_key text NOT NULL,body_hash text NOT NULL,response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(key_id,request_key)
);
ALTER TABLE api_mutation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_mutation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY api_mutation_receipts_isolation ON api_mutation_receipts USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT ON api_mutation_receipts TO crm_runtime;
GRANT USAGE,SELECT ON api_mutation_receipts_id_seq TO crm_runtime;
