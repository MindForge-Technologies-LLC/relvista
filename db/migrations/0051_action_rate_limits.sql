-- One row per actor/action, rather than one row per minute, bounds storage
-- without DELETE grants or a privileged cleanup job. All workers share it.
CREATE TABLE action_rate_limits (
 org_id bigint NOT NULL REFERENCES organisations(id),
 user_id bigint NOT NULL REFERENCES users(id),
 action text NOT NULL CHECK(action IN ('invite','mailbox_write','export','billing')),
 window_start timestamptz NOT NULL DEFAULT date_trunc('minute',now()),
 requests integer NOT NULL DEFAULT 1 CHECK(requests > 0),
 PRIMARY KEY(org_id,user_id,action)
);
ALTER TABLE action_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_rate_limits FORCE ROW LEVEL SECURITY;
CREATE POLICY action_rate_limits_scope ON action_rate_limits USING(org_id=app_current_org_id() AND user_id=app_current_user_id()) WITH CHECK(org_id=app_current_org_id() AND user_id=app_current_user_id());
GRANT SELECT,INSERT,UPDATE ON action_rate_limits TO crm_runtime;
