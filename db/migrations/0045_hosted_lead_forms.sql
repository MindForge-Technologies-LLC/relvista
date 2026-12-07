CREATE TABLE lead_forms (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),
 public_id text NOT NULL UNIQUE,created_by bigint NOT NULL REFERENCES users(id),
 title text NOT NULL,description text NOT NULL DEFAULT '',source text NOT NULL,
 owner_id bigint REFERENCES users(id),show_company boolean NOT NULL DEFAULT true,
 show_notes boolean NOT NULL DEFAULT true,privacy_url text NOT NULL,
 success_message text NOT NULL DEFAULT 'Thank you. Your enquiry has been received.',
 enabled boolean NOT NULL DEFAULT false,revision integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz
);
CREATE TABLE lead_form_usage (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),form_id bigint NOT NULL REFERENCES lead_forms(id),
 minute timestamptz NOT NULL,requests integer NOT NULL DEFAULT 1,UNIQUE(form_id,minute)
);
CREATE TABLE lead_form_receipts (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),form_id bigint NOT NULL REFERENCES lead_forms(id),
 request_key text NOT NULL,body_hash text NOT NULL,lead_id bigint NOT NULL REFERENCES leads(id),
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(form_id,request_key)
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['lead_forms','lead_form_usage','lead_form_receipts'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I ON %I USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id())',t||'_isolation',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO crm_runtime',t);
 EXECUTE format('GRANT USAGE,SELECT ON %I TO crm_runtime',t||'_id_seq');
END LOOP;END $$;
CREATE TRIGGER lead_forms_revision BEFORE UPDATE ON lead_forms FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER lead_forms_audit AFTER INSERT OR UPDATE ON lead_forms FOR EACH ROW EXECUTE FUNCTION app_record_audit('title,source,owner_id,enabled,deleted_at');
-- Public links resolve only the scope. Every subsequent access uses forced RLS.
-- A removed/demoted publisher cannot leave an unattended collection form live.
CREATE FUNCTION app_lead_form_identity(token text) RETURNS TABLE(org_id bigint,id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT f.org_id,f.id FROM public.lead_forms f
 JOIN public.organisations o ON o.id=f.org_id AND o.deleted_at IS NULL
 JOIN public.memberships m ON m.org_id=f.org_id AND m.user_id=f.created_by AND m.deleted_at IS NULL AND m.role IN ('owner','admin')
 JOIN public.users u ON u.id=m.user_id AND u.deleted_at IS NULL
 WHERE f.public_id=token AND f.enabled AND f.deleted_at IS NULL
$$;
REVOKE ALL ON FUNCTION app_lead_form_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_lead_form_identity(text) TO crm_runtime;
