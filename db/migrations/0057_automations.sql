-- Automations, from the Twenty CRM comparison.
--
-- Twenty's workflows are a general visual programme: triggers, record
-- actions, branches, code, HTTP calls. What a small sales team uses them for
-- is a handful of "when this happens, make sure somebody does that" rules —
-- the deal reaches Proposal, create the follow-up; a lead arrives, tell its
-- owner. This is that, as one trigger and one action per rule, and nothing a
-- workspace can use to run arbitrary code or call arbitrary URLs.
--
-- ## Driven by the audit log, like webhooks
--
-- Every change to a deal, account, lead or task is already written to
-- `audit_events` by a trigger the application cannot forge. An automation
-- keeps a cursor into that log and the scheduler sweep evaluates new events
-- every fifteen minutes. So a rule sees changes from every path — the UI,
-- the API, CSV import, bulk edit — and a new rule starts from "now" rather
-- than replaying history.
--
-- ## At most once per event
--
-- `automation_runs` has one row per (automation, event), inserted in the
-- same transaction as the action it records. A sweep that is retried, or two
-- sweeps that overlap, cannot act twice on the same event. The table is
-- append-only to the application: SELECT and INSERT, no UPDATE or DELETE.

CREATE TABLE automations (
  id              bigserial PRIMARY KEY,
  org_id          bigint  NOT NULL REFERENCES organisations(id),
  name            text    NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  enabled         boolean NOT NULL DEFAULT true,
  trigger_type    text    NOT NULL CHECK (trigger_type IN
                    ('deal_stage_entered','deal_created','company_created','lead_created','task_completed')),
  trigger_stage_id bigint REFERENCES pipeline_stages(id),
  action_type     text    NOT NULL CHECK (action_type IN ('create_task','notify','email')),
  recipient       text    NOT NULL DEFAULT 'record_owner' CHECK (recipient IN ('record_owner','actor','specific_user')),
  recipient_user_id bigint REFERENCES users(id),
  task_title      text    CHECK (task_title IS NULL OR length(task_title) BETWEEN 1 AND 200),
  task_due_days   integer CHECK (task_due_days IS NULL OR task_due_days BETWEEN 0 AND 365),
  message         text    CHECK (message IS NULL OR length(message) BETWEEN 1 AND 500),
  cursor          bigint  NOT NULL DEFAULT 0,
  created_by      bigint  NOT NULL REFERENCES users(id),
  revision        integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  CHECK (trigger_type <> 'deal_stage_entered' OR trigger_stage_id IS NOT NULL),
  CHECK (recipient <> 'specific_user' OR recipient_user_id IS NOT NULL),
  CHECK (action_type <> 'create_task' OR task_title IS NOT NULL),
  CHECK (action_type = 'create_task' OR message IS NOT NULL)
);
CREATE INDEX automations_live ON automations (org_id) WHERE deleted_at IS NULL AND enabled;

CREATE TABLE automation_runs (
  id            bigserial PRIMARY KEY,
  org_id        bigint NOT NULL REFERENCES organisations(id),
  automation_id bigint NOT NULL REFERENCES automations(id),
  event_id      bigint NOT NULL REFERENCES audit_events(id),
  outcome       text   NOT NULL CHECK (outcome IN ('done','skipped')),
  detail        text   NOT NULL DEFAULT '' CHECK (length(detail) <= 300),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (automation_id, event_id)
);
CREATE INDEX automation_runs_recent ON automation_runs (org_id, automation_id, id DESC);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['automations','automation_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id())', t || '_isolation', t);
    EXECUTE format('GRANT USAGE, SELECT ON %I TO crm_runtime', t || '_id_seq');
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON automations TO crm_runtime;
GRANT SELECT, INSERT ON automation_runs TO crm_runtime;

CREATE TRIGGER automations_revision BEFORE UPDATE ON automations
  FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER automations_audit AFTER INSERT OR UPDATE ON automations
  FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,enabled,trigger_type,trigger_stage_id,action_type,recipient,recipient_user_id,task_title,task_due_days,message,deleted_at');

-- Automation emails go through the outbox like every other message.
ALTER TABLE delivery_outbox DROP CONSTRAINT delivery_outbox_kind_check;
ALTER TABLE delivery_outbox ADD CONSTRAINT delivery_outbox_kind_check
  CHECK (kind IN ('invitation','task','digest','report','sequence','billing','automation'));
