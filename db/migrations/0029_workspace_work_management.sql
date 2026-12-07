-- Add the collaboration surfaces without making teams a second tenancy.
ALTER TABLE organisations ADD COLUMN timezone text NOT NULL DEFAULT 'UTC';
ALTER TABLE organisations ADD COLUMN week_starts_on integer NOT NULL DEFAULT 1 CHECK (week_starts_on BETWEEN 0 AND 6);
ALTER TABLE organisations ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE contacts ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE teams ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE teams ADD CONSTRAINT teams_org_identity UNIQUE (org_id, id);

CREATE TABLE sprints (
  id bigserial PRIMARY KEY,
  org_id bigint NOT NULL REFERENCES organisations(id),
  team_id bigint NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  goal text NOT NULL DEFAULT '' CHECK (length(goal) <= 2000),
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'completed')),
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  FOREIGN KEY (org_id, team_id) REFERENCES teams(org_id, id),
  UNIQUE (org_id, team_id, id)
);
-- One active cycle per team. This holds even when two managers start sprints together.
CREATE UNIQUE INDEX sprints_one_active ON sprints(org_id, team_id) WHERE status = 'active' AND deleted_at IS NULL;
ALTER TABLE tasks ADD COLUMN team_id bigint;
ALTER TABLE tasks ADD COLUMN sprint_id bigint;
ALTER TABLE tasks ADD COLUMN status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'blocked', 'done'));
ALTER TABLE tasks ADD COLUMN description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000);
ALTER TABLE tasks ADD COLUMN priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent'));
ALTER TABLE tasks ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD CONSTRAINT tasks_team_scope FOREIGN KEY (org_id, team_id) REFERENCES teams(org_id, id);
ALTER TABLE tasks ADD CONSTRAINT tasks_sprint_scope FOREIGN KEY (org_id, team_id, sprint_id) REFERENCES sprints(org_id, team_id, id);
ALTER TABLE tasks ADD CONSTRAINT tasks_sprint_needs_team CHECK (sprint_id IS NULL OR team_id IS NOT NULL);
UPDATE tasks SET status = 'done' WHERE completed_at IS NOT NULL;
CREATE INDEX tasks_board ON tasks(org_id, team_id, sprint_id, status, due_on) WHERE deleted_at IS NULL;

-- Legacy company-panel completion and the board must be one state machine.
-- Status is the workflow; completion timestamps are evidence of when/who.
CREATE FUNCTION app_task_workflow() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
    NEW.status := CASE WHEN NEW.completed_at IS NULL THEN 'todo' ELSE 'done' END;
  END IF;
  IF NEW.status = 'done' THEN
    NEW.completed_at := coalesce(NEW.completed_at, now());
    NEW.completed_by := coalesce(NEW.completed_by, app_current_user_id());
  ELSE
    NEW.completed_at := NULL; NEW.completed_by := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_workflow BEFORE INSERT OR UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION app_task_workflow();
ALTER TABLE tasks ADD CONSTRAINT tasks_status_completion CHECK ((status = 'done') = (completed_at IS NOT NULL));

CREATE FUNCTION app_bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.revision := OLD.revision + 1; NEW.updated_at := now(); RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['organisations', 'contacts', 'teams', 'tasks', 'sprints'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_bump_revision()', t || '_revision', t);
  END LOOP;
END $$;

CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  org_id bigint NOT NULL REFERENCES organisations(id),
  entity_type text NOT NULL,
  entity_id bigint NOT NULL,
  operation text NOT NULL CHECK (operation IN ('created', 'updated', 'archived', 'restored')),
  actor_id bigint REFERENCES users(id),
  actor_name text,
  before_data jsonb,
  after_data jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_events_history ON audit_events(org_id, entity_type, entity_id, id DESC);
CREATE INDEX audit_events_recent ON audit_events(org_id, id DESC);

-- Receipts deduplicate in-app due reminders per assignee and due date.
CREATE TABLE task_reminders (
  org_id bigint NOT NULL REFERENCES organisations(id),
  task_id bigint NOT NULL REFERENCES tasks(id),
  user_id bigint NOT NULL REFERENCES users(id),
  due_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, task_id, user_id, due_on)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['sprints', 'audit_events', 'task_reminders'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id())', t || '_isolation', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON sprints TO crm_runtime;
GRANT USAGE, SELECT ON SEQUENCE sprints_id_seq TO crm_runtime;
GRANT SELECT ON audit_events TO crm_runtime;
GRANT SELECT, INSERT ON task_reminders TO crm_runtime;
GRANT SELECT ON schema_migrations TO crm_runtime;

-- Capture only explicitly approved fields. Invitation tokens, Stripe IDs and
-- other credentials never enter a second table through an automatic snapshot.
CREATE FUNCTION app_record_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  source jsonb := to_jsonb(NEW); prior jsonb; after_value jsonb; before_value jsonb;
  tenant bigint; actor bigint; actor_label text; event text;
BEGIN
  tenant := CASE WHEN TG_TABLE_NAME = 'organisations' THEN NEW.id ELSE (source->>'org_id')::bigint END;
  SELECT jsonb_object_agg(key, value) INTO after_value FROM jsonb_each(source) WHERE key = ANY(string_to_array(TG_ARGV[0], ','));
  IF TG_OP = 'UPDATE' THEN
    prior := to_jsonb(OLD);
    SELECT jsonb_object_agg(key, value) INTO before_value FROM jsonb_each(prior) WHERE key = ANY(string_to_array(TG_ARGV[0], ','));
    IF before_value IS NOT DISTINCT FROM after_value THEN RETURN NEW; END IF;
  END IF;
  SELECT m.user_id, u.name INTO actor, actor_label FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.org_id = tenant AND m.user_id = app_current_user_id() AND m.deleted_at IS NULL;
  event := CASE WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN prior->>'deleted_at' IS NULL AND source->>'deleted_at' IS NOT NULL THEN 'archived'
    WHEN prior->>'deleted_at' IS NOT NULL AND source->>'deleted_at' IS NULL THEN 'restored'
    ELSE 'updated' END;
  INSERT INTO audit_events(org_id, entity_type, entity_id, operation, actor_id, actor_name, before_data, after_data)
    VALUES (tenant, TG_TABLE_NAME, NEW.id, event, actor, actor_label, before_value, after_value);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_record_audit() FROM PUBLIC;
CREATE TRIGGER organisations_audit AFTER INSERT OR UPDATE ON organisations FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,slug,timezone,week_starts_on,deleted_at');
CREATE TRIGGER memberships_audit AFTER INSERT OR UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION app_record_audit('user_id,role,deleted_at');
CREATE TRIGGER invitations_audit AFTER INSERT OR UPDATE ON invitations FOR EACH ROW EXECUTE FUNCTION app_record_audit('email,role,accepted_at,revoked_at,expires_at');
CREATE TRIGGER teams_audit AFTER INSERT OR UPDATE ON teams FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,slug,deleted_at');
CREATE TRIGGER team_members_audit AFTER INSERT OR UPDATE ON team_members FOR EACH ROW EXECUTE FUNCTION app_record_audit('team_id,user_id,deleted_at');
CREATE TRIGGER pipelines_audit AFTER INSERT OR UPDATE ON pipelines FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,is_default,position,deleted_at');
CREATE TRIGGER pipeline_stages_audit AFTER INSERT OR UPDATE ON pipeline_stages FOR EACH ROW EXECUTE FUNCTION app_record_audit('pipeline_id,name,position,probability,outcome,deleted_at');
CREATE TRIGGER contacts_audit AFTER INSERT OR UPDATE ON contacts FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,email,phone,title,company_id,is_primary,deleted_at');
CREATE TRIGGER tasks_audit AFTER INSERT OR UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION app_record_audit('title,description,company_id,assignee_id,team_id,sprint_id,status,priority,due_on,completed_at,completed_by,deleted_at');
CREATE TRIGGER sprints_audit AFTER INSERT OR UPDATE ON sprints FOR EACH ROW EXECUTE FUNCTION app_record_audit('team_id,name,goal,starts_on,ends_on,status,deleted_at');
CREATE TRIGGER saved_reports_audit AFTER INSERT OR UPDATE ON saved_reports FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,filters,deleted_at');
-- Billing events already carry their own immutable receipt. Subscription
-- state is recorded without copying payment-provider identifiers.
CREATE TRIGGER subscriptions_audit AFTER INSERT OR UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION app_record_audit('status,seats,cancel_at_period_end,current_period_end');
