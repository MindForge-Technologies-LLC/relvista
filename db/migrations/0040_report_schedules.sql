CREATE TABLE report_schedules (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),report_id bigint NOT NULL REFERENCES saved_reports(id),user_id bigint NOT NULL REFERENCES users(id),
 cadence text NOT NULL CHECK(cadence IN ('daily','weekly')),enabled boolean NOT NULL DEFAULT true,
 UNIQUE(org_id,report_id,user_id)
);
ALTER TABLE report_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_schedules FORCE ROW LEVEL SECURITY;
CREATE POLICY report_schedules_isolation ON report_schedules USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id());
GRANT SELECT,INSERT,UPDATE ON report_schedules TO crm_runtime;
GRANT USAGE,SELECT ON report_schedules_id_seq TO crm_runtime;
ALTER TABLE delivery_outbox DROP CONSTRAINT delivery_outbox_kind_check;
ALTER TABLE delivery_outbox ADD CONSTRAINT delivery_outbox_kind_check CHECK(kind IN ('invitation','task','digest','report'));
ALTER TABLE delivery_outbox ADD COLUMN report_schedule_id bigint REFERENCES report_schedules(id);
