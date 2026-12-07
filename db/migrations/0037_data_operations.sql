ALTER TABLE companies ADD COLUMN merged_into_id bigint REFERENCES companies(id);
ALTER TABLE contacts ADD COLUMN merged_into_id bigint REFERENCES contacts(id);
CREATE TABLE closure_requests (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),requested_by bigint NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(length(reason)<=2000),status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','canceled','completed')),
 created_at timestamptz NOT NULL DEFAULT now(),resolved_at timestamptz
);
CREATE UNIQUE INDEX closure_pending ON closure_requests(org_id) WHERE status='requested';
ALTER TABLE closure_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE closure_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY closure_requests_isolation ON closure_requests USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT,UPDATE ON closure_requests TO crm_runtime;
GRANT USAGE,SELECT ON closure_requests_id_seq TO crm_runtime;
CREATE TRIGGER closure_requests_audit AFTER INSERT OR UPDATE ON closure_requests FOR EACH ROW EXECUTE FUNCTION app_record_audit('requested_by,reason,status,resolved_at');
