ALTER TABLE oauth_requests ADD COLUMN write_access boolean NOT NULL DEFAULT false;
ALTER TABLE mailbox_connections ADD COLUMN write_access boolean NOT NULL DEFAULT false;
ALTER TABLE mailbox_items ADD COLUMN remote_etag text;
ALTER TABLE mailbox_items ADD COLUMN ends_at timestamptz;
CREATE TABLE mailbox_operations (
 id bigserial PRIMARY KEY,org_id bigint NOT NULL REFERENCES organisations(id),user_id bigint NOT NULL REFERENCES users(id),
 connection_id bigint NOT NULL REFERENCES mailbox_connections(id),request_key text NOT NULL,body_hash text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('send','create_event','update_event','delete_event')),
 status text NOT NULL DEFAULT 'sending' CHECK(status IN ('sending','sent','uncertain')),
 payload text NOT NULL,provider_ref text,error text,created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 UNIQUE(org_id,user_id,request_key)
);
ALTER TABLE mailbox_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailbox_operations FORCE ROW LEVEL SECURITY;
CREATE POLICY mailbox_operations_isolation ON mailbox_operations USING(org_id=app_current_org_id() AND user_id=app_current_user_id()) WITH CHECK(org_id=app_current_org_id() AND user_id=app_current_user_id());
GRANT SELECT,INSERT,UPDATE ON mailbox_operations TO crm_runtime;
GRANT USAGE,SELECT ON mailbox_operations_id_seq TO crm_runtime;
