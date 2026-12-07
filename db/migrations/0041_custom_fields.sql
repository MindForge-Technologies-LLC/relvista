CREATE TABLE custom_fields (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),entity_type text NOT NULL CHECK(entity_type IN ('companies','contacts','deals')),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),kind text NOT NULL CHECK(kind IN ('text','number','date','boolean','choice')),options jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz
);
CREATE TABLE custom_field_values (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),field_id bigint NOT NULL REFERENCES custom_fields(id),entity_id bigint NOT NULL,
 value jsonb NOT NULL,revision integer NOT NULL DEFAULT 1,UNIQUE(field_id,entity_id)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['custom_fields','custom_field_values'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I ON %I USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id())',t||'_isolation',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO crm_runtime',t);EXECUTE format('GRANT USAGE,SELECT ON %I TO crm_runtime',t||'_id_seq');
END LOOP;END $$;
CREATE TRIGGER custom_values_revision BEFORE UPDATE ON custom_field_values FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER custom_fields_audit AFTER INSERT OR UPDATE ON custom_fields FOR EACH ROW EXECUTE FUNCTION app_record_audit('entity_type,name,kind,options,deleted_at');
CREATE TRIGGER custom_values_audit AFTER INSERT OR UPDATE ON custom_field_values FOR EACH ROW EXECUTE FUNCTION app_record_audit('field_id,entity_id,value');
