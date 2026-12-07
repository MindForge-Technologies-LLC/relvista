CREATE TABLE email_sequences (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),name text NOT NULL,steps jsonb NOT NULL,
 paused boolean NOT NULL DEFAULT true,created_by bigint NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sequence_enrollments (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),sequence_id bigint NOT NULL REFERENCES email_sequences(id),contact_id bigint NOT NULL REFERENCES contacts(id),
 consent_evidence text NOT NULL,consented_at timestamptz NOT NULL DEFAULT now(),enrolled_by bigint NOT NULL REFERENCES users(id),
 step_index integer NOT NULL DEFAULT 0,next_at timestamptz NOT NULL DEFAULT now(),status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','stopped','replied','unsubscribed','bounced')),
 unsubscribe_hash text NOT NULL UNIQUE,unsubscribe_token text NOT NULL,UNIQUE(sequence_id,contact_id)
);
CREATE TABLE email_suppressions (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),email text NOT NULL,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(org_id,email)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['email_sequences','sequence_enrollments','email_suppressions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I ON %I USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id())',t||'_isolation',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO crm_runtime',t);EXECUTE format('GRANT USAGE,SELECT ON %I TO crm_runtime',t||'_id_seq');
END LOOP;END $$;
ALTER TABLE delivery_outbox DROP CONSTRAINT delivery_outbox_kind_check;
ALTER TABLE delivery_outbox ADD CONSTRAINT delivery_outbox_kind_check CHECK(kind IN ('invitation','task','digest','report','sequence'));
ALTER TABLE delivery_outbox ADD COLUMN enrollment_id bigint REFERENCES sequence_enrollments(id);
CREATE FUNCTION app_unsubscribe_identity(hash text) RETURNS TABLE(org_id bigint,id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT org_id,id FROM public.sequence_enrollments WHERE unsubscribe_hash=hash
$$;
REVOKE ALL ON FUNCTION app_unsubscribe_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_unsubscribe_identity(text) TO crm_runtime;
CREATE TRIGGER sequences_audit AFTER INSERT OR UPDATE ON email_sequences FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,paused,steps');
CREATE TRIGGER enrollments_audit AFTER INSERT OR UPDATE ON sequence_enrollments FOR EACH ROW EXECUTE FUNCTION app_record_audit('sequence_id,contact_id,consent_evidence,status,step_index');
