-- Renewal follow-ups and recurring commitments: roadmap R22 and the P2
-- enhancements to the weekly review. Two things a service team does on a
-- calendar rather than in response to anything, which is exactly why they get
-- forgotten.

-- ---------------------------------------------------------------------------
-- Renewals
-- ---------------------------------------------------------------------------
-- A won deal can carry the date its contract comes up again. That is all the
-- deal stores. The reminder is not a column on the deal, for two reasons that
-- were both learned elsewhere in this schema:
--
--  * `deals_revision` bumps on every UPDATE, so a scheduler that wrote "I have
--    reminded about this" back onto the row would hand a stale-edit conflict
--    to whoever had the deal open at the time, for a change they did not make.
--  * "Has this been done already?" is a receipt, and receipts here are their
--    own append-only table keyed by the thing they are a receipt *for* — the
--    same shape as `task_reminders`. Keying by (deal, renewal date) means
--    moving the date earns a new reminder without anything being reset, and a
--    sweep that runs twice cannot create two.
ALTER TABLE deals ADD COLUMN renewal_on date;

CREATE TABLE deal_renewal_reminders (
  org_id bigint NOT NULL REFERENCES organisations(id),
  deal_id bigint NOT NULL REFERENCES deals(id),
  renewal_on date NOT NULL,
  task_id bigint NOT NULL REFERENCES tasks(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, deal_id, renewal_on)
);
ALTER TABLE deal_renewal_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_renewal_reminders FORCE ROW LEVEL SECURITY;
CREATE POLICY deal_renewal_reminders_isolation ON deal_renewal_reminders
  USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id());
-- Append-only, like every other receipt: no UPDATE and no DELETE. A reminder
-- that could be edited is one that could be made to say it never happened.
GRANT SELECT, INSERT ON deal_renewal_reminders TO crm_runtime;

-- The sweep looks for won deals whose renewal is near and unreminded.
CREATE INDEX deals_renewal_due ON deals(org_id, renewal_on)
  WHERE renewal_on IS NOT NULL AND deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Recurring tasks
-- ---------------------------------------------------------------------------
-- No CHECK tying recurrence to a due date. It was the obvious constraint and
-- it would have been wrong: the editor, the bulk editor, the API and the board
-- can each clear a due date, and none of them know about recurrence, so the
-- constraint would have surfaced as a 500 from four places. A recurring task
-- with no date repeats from the day it was finished instead.
ALTER TABLE tasks ADD COLUMN recurrence text NOT NULL DEFAULT 'none'
  CHECK (recurrence IN ('none', 'weekly', 'biweekly', 'monthly'));
ALTER TABLE tasks ADD COLUMN recurred_from bigint REFERENCES tasks(id);
-- One successor per task, ever. Completing, reopening and completing again
-- must not leave two copies of next week's commitment on the board.
CREATE UNIQUE INDEX tasks_one_successor ON tasks(recurred_from)
  WHERE recurred_from IS NOT NULL;

-- A trigger rather than application code, because a task can be completed
-- from the board, the editor, an account's task list, the bulk editor and the
-- public API. Five call sites remembering to do the same thing is four more
-- than will. `tasks_workflow` already normalises status and completion in a
-- BEFORE trigger, so by the time this runs `completed_at` is the truth.
CREATE FUNCTION app_task_recur() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  step interval;
  today date;
  next_due date;
BEGIN
  step := CASE NEW.recurrence
    WHEN 'weekly' THEN interval '7 days'
    WHEN 'biweekly' THEN interval '14 days'
    ELSE interval '1 month'
  END;
  -- The workspace's day, not the server's: the same reason the task board
  -- computes "overdue" this way.
  SELECT (now() AT TIME ZONE o.timezone)::date INTO today
    FROM organisations o WHERE o.id = NEW.org_id;
  today := coalesce(today, current_date);
  -- From the date it was due, so a weekly Monday task stays on Mondays when
  -- it is finished on a Thursday. Then forward past today: a task finished
  -- three weeks late should produce next week's, not three overdue copies.
  next_due := (coalesce(NEW.due_on, today) + step)::date;
  WHILE next_due <= today LOOP
    next_due := (next_due + step)::date;
  END LOOP;
  -- Same account, deal, team, owner and priority. Not the sprint: a finished
  -- sprint is frozen, and next week's occurrence belongs to whichever sprint
  -- somebody plans it into.
  INSERT INTO tasks (org_id, company_id, deal_id, team_id, title, description,
                     priority, assignee_id, created_by, due_on, recurrence, recurred_from)
  VALUES (NEW.org_id, NEW.company_id, NEW.deal_id, NEW.team_id, NEW.title, NEW.description,
          NEW.priority, NEW.assignee_id, NEW.completed_by, next_due, NEW.recurrence, NEW.id)
  ON CONFLICT (recurred_from) WHERE recurred_from IS NOT NULL DO NOTHING;
  RETURN NULL;
END $$;

CREATE TRIGGER tasks_recur AFTER UPDATE ON tasks FOR EACH ROW
  WHEN (OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL
        AND NEW.recurrence <> 'none' AND NEW.deleted_at IS NULL)
  EXECUTE FUNCTION app_task_recur();

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
-- The audit trigger takes an allowlist and silently ignores columns it was not
-- told about, so a new column is unaudited until it is named here. Both of
-- these change what somebody is committed to, which is what the log is for.
DROP TRIGGER deals_audit ON deals;
CREATE TRIGGER deals_audit AFTER INSERT OR UPDATE ON deals FOR EACH ROW EXECUTE FUNCTION app_record_audit('name,company_id,pipeline_id,stage_id,owner_id,value_minor,currency,probability,expected_close,closed_at,deleted_at,lost_reason,handoff_at,renewal_on');
DROP TRIGGER tasks_audit ON tasks;
CREATE TRIGGER tasks_audit AFTER INSERT OR UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION app_record_audit('title,description,company_id,assignee_id,team_id,sprint_id,status,priority,due_on,completed_at,completed_by,deleted_at,recurrence');
