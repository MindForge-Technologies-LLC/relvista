CREATE TABLE api_keys (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),created_by bigint NOT NULL REFERENCES users(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),token_hash text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL DEFAULT now()+interval '90 days',revoked_at timestamptz
);
CREATE TABLE api_usage (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),key_id bigint NOT NULL REFERENCES api_keys(id),
 minute timestamptz NOT NULL,requests integer NOT NULL DEFAULT 1,UNIQUE(key_id,minute)
);
CREATE TABLE api_receipts (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),key_id bigint NOT NULL REFERENCES api_keys(id),
 request_key text NOT NULL,body_hash text NOT NULL,lead_id bigint NOT NULL REFERENCES leads(id),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(key_id,request_key)
);
CREATE TABLE webhook_endpoints (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),url text NOT NULL,secret text NOT NULL,
 format text NOT NULL CHECK(format IN ('json','slack')),cursor bigint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),deleted_at timestamptz
);
CREATE TABLE webhook_deliveries (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),endpoint_id bigint NOT NULL REFERENCES webhook_endpoints(id),event_id bigint NOT NULL REFERENCES audit_events(id),
 attempts integer NOT NULL DEFAULT 0,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','canceled')),
 available_at timestamptz NOT NULL DEFAULT now(),last_status integer,UNIQUE(endpoint_id,event_id)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['api_keys','api_usage','api_receipts','webhook_endpoints','webhook_deliveries'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY %I ON %I USING(org_id=app_current_org_id()) WITH CHECK(org_id=app_current_org_id())',t||'_isolation',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO crm_runtime',t);EXECUTE format('GRANT USAGE,SELECT ON %I TO crm_runtime',t||'_id_seq');
END LOOP;END $$;
CREATE FUNCTION app_api_identity(hash text) RETURNS TABLE(org_id bigint,user_id bigint,key_id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT k.org_id,k.created_by,k.id FROM public.api_keys k JOIN public.organisations o ON o.id=k.org_id AND o.deleted_at IS NULL JOIN public.memberships m ON m.org_id=k.org_id AND m.user_id=k.created_by AND m.deleted_at IS NULL AND m.role IN ('owner','admin') JOIN public.users u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE k.token_hash=hash AND k.revoked_at IS NULL AND k.expires_at>now()
$$;
REVOKE ALL ON FUNCTION app_api_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_api_identity(text) TO crm_runtime;
