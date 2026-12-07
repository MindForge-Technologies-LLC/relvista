ALTER TABLE pipelines ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE pipeline_stages ADD COLUMN revision integer NOT NULL DEFAULT 1;
CREATE TRIGGER pipelines_revision BEFORE UPDATE ON pipelines FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER pipeline_stages_revision BEFORE UPDATE ON pipeline_stages FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
ALTER TABLE deals ADD COLUMN lost_reason text NOT NULL DEFAULT '' CHECK(length(lost_reason)<=2000);
ALTER TABLE deals ADD COLUMN handoff_at timestamptz;
CREATE TABLE deal_stakeholders (
 id bigserial PRIMARY KEY, org_id bigint NOT NULL REFERENCES organisations(id),
 deal_id bigint NOT NULL REFERENCES deals(id), contact_id bigint NOT NULL REFERENCES contacts(id),
 role text NOT NULL CHECK(length(btrim(role)) BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE UNIQUE INDEX deal_stakeholder_live ON deal_stakeholders(deal_id,contact_id) WHERE deleted_at IS NULL;
ALTER TABLE deal_stakeholders ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_stakeholders FORCE ROW LEVEL SECURITY;
CREATE POLICY deal_stakeholders_isolation ON deal_stakeholders USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT,UPDATE ON deal_stakeholders TO crm_runtime;
GRANT USAGE,SELECT ON deal_stakeholders_id_seq TO crm_runtime;
CREATE TRIGGER deal_stakeholders_audit AFTER INSERT OR UPDATE ON deal_stakeholders FOR EACH ROW EXECUTE FUNCTION app_record_audit('deal_id,contact_id,role,deleted_at');
DROP TRIGGER deals_audit ON deals;
CREATE TRIGGER deals_audit AFTER INSERT OR UPDATE ON deals FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,company_id,pipeline_id,stage_id,owner_id,value_minor,currency,probability,expected_close,closed_at,deleted_at,lost_reason,handoff_at');
