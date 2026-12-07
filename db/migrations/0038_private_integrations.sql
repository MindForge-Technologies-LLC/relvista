CREATE TABLE mailbox_connections (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),user_id bigint NOT NULL REFERENCES users(id),
 provider text NOT NULL CHECK(provider IN ('google','microsoft')),credentials text NOT NULL,
 mail_cursor text,calendar_cursor text,last_synced_at timestamptz,deleted_at timestamptz,
 UNIQUE(org_id,user_id,provider)
);
CREATE TABLE oauth_requests (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),user_id bigint NOT NULL REFERENCES users(id),
 provider text NOT NULL CHECK(provider IN ('google','microsoft')),state_hash text NOT NULL UNIQUE,verifier text NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',used_at timestamptz
);
CREATE TABLE mailbox_items (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),user_id bigint NOT NULL REFERENCES users(id),
 connection_id bigint NOT NULL REFERENCES mailbox_connections(id),external_id text NOT NULL,kind text NOT NULL CHECK(kind IN ('email','meeting')),
 subject text NOT NULL,sender text NOT NULL DEFAULT '',occurred_at timestamptz NOT NULL,
 shared_activity_id bigint REFERENCES activities(id),deleted_at timestamptz,
 UNIQUE(connection_id,kind,external_id)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['mailbox_connections','oauth_requests','mailbox_items'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 -- Private mailbox data requires BOTH tenant and authenticated user scope.
 EXECUTE format('CREATE POLICY %I ON %I USING(org_id=app_current_org_id() AND user_id=app_current_user_id()) WITH CHECK(org_id=app_current_org_id() AND user_id=app_current_user_id())',t||'_isolation',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO crm_runtime',t);
 EXECUTE format('GRANT USAGE,SELECT ON %I TO crm_runtime',t||'_id_seq');
END LOOP;END $$;
