CREATE TABLE delivery_preferences (
 id bigserial PRIMARY KEY, org_id bigint NOT NULL REFERENCES organisations(id), user_id bigint NOT NULL REFERENCES users(id),
 email_enabled boolean NOT NULL DEFAULT true, weekly_digest boolean NOT NULL DEFAULT false,
 UNIQUE(org_id,user_id)
);
CREATE TABLE delivery_outbox (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),
 user_id bigint REFERENCES users(id),invitation_id bigint REFERENCES invitations(id),task_id bigint REFERENCES tasks(id),
 kind text NOT NULL CHECK(kind IN ('invitation','task','digest')),
 dedupe_key text NOT NULL,recipient text NOT NULL,subject text NOT NULL,
 -- Invitation links and message content are encrypted at rest; logs omit them.
 payload text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','canceled')),
 attempts integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT now(),locked_until timestamptz,
 provider_id text,last_error text,created_at timestamptz NOT NULL DEFAULT now(),sent_at timestamptz,
 UNIQUE(org_id,dedupe_key)
);
CREATE INDEX delivery_outbox_due ON delivery_outbox(org_id,available_at) WHERE status IN ('pending','sending');
CREATE TABLE delivery_attempts (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),delivery_id bigint NOT NULL REFERENCES delivery_outbox(id),
 outcome text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['delivery_preferences','delivery_outbox','delivery_attempts'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I ON %I USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id())',t||'_isolation',t);
 EXECUTE format('GRANT USAGE,SELECT ON %I TO crm_runtime',t||'_id_seq');
END LOOP;END $$;
GRANT SELECT,INSERT,UPDATE ON delivery_preferences,delivery_outbox TO crm_runtime;
GRANT SELECT,INSERT ON delivery_attempts TO crm_runtime;
-- The scheduler gets IDs, never customer records, without a tenant. Every
-- subsequent read/write must establish an ordinary forced-RLS transaction.
CREATE FUNCTION app_job_organisations(after_id bigint) RETURNS TABLE(id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT id FROM public.organisations WHERE deleted_at IS NULL AND id>after_id ORDER BY id LIMIT 100
$$;
REVOKE ALL ON FUNCTION app_job_organisations(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_job_organisations(bigint) TO crm_runtime;
