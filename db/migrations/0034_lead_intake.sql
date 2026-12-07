-- Leads keep acquisition facts after conversion, instead of pretending that
-- an unqualified enquiry is already forecastable revenue.
CREATE TABLE leads (
 id bigserial PRIMARY KEY, org_id bigint NOT NULL REFERENCES organisations(id),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 email text, company_name text NOT NULL DEFAULT '', source text NOT NULL DEFAULT 'Manual',
 notes text NOT NULL DEFAULT '', owner_id bigint REFERENCES users(id),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','qualified','disqualified','converted')),
 converted_deal_id bigint REFERENCES deals(id), revision integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 CHECK(length(source)<=200 AND length(notes)<=10000 AND length(company_name)<=200),
 CHECK(email IS NULL OR email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
);
CREATE INDEX leads_inbox ON leads(org_id,status,id) WHERE deleted_at IS NULL;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads FORCE ROW LEVEL SECURITY;
CREATE POLICY leads_isolation ON leads USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT,UPDATE ON leads TO crm_runtime;
GRANT USAGE,SELECT ON leads_id_seq TO crm_runtime;
CREATE TRIGGER leads_revision BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER leads_audit AFTER INSERT OR UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,email,company_name,source,notes,owner_id,status,converted_deal_id,deleted_at');
