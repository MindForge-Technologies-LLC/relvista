-- Tasks, so the number the panel shows is something somebody can act on.
--
-- `activities.kind` has accepted 'task' since 0002, `company_detail` counts
-- those rows, and the detail panel renders "Notes & tasks". So the concept
-- existed in the data and on the screen, and there was nowhere at all to
-- create a task, see one, assign one or mark one done. A figure the reader
-- cannot trace to a screen is the thing this schema has been removing
-- everywhere else.
--
-- ## Why this is a table and not two columns on `activities`
--
-- Because a task is finished, and an activity never changes. `crm_app` holds
-- SELECT and INSERT on `activities` and deliberately not UPDATE —
-- `isolation.test.ts` asserts it — so "mark done" cannot be an edit to a
-- logged activity without giving away the property that makes the log worth
-- trusting. The two are different kinds of thing wearing the same word: an
-- activity is a record that something happened, a task is a commitment that
-- something will.
--
-- Completing a task writes an activity, so the log still shows the work. The
-- 'task' activity kind is kept for exactly that.
--
-- ## Why UPDATE is granted here and DELETE is not
--
-- A task's whole life is edits: reassigned, rescheduled, completed, reopened.
-- Removing one is a soft delete, like a company — the deals and the history
-- that reference the account stay readable, and a task deleted by accident is
-- recoverable.

CREATE TABLE IF NOT EXISTS tasks (
  id           bigserial   PRIMARY KEY,
  org_id       bigint      NOT NULL REFERENCES organisations(id),
  /*
   * What it is about. A task belongs to an account, a deal, both, or
   * neither — "call the legal team back" is real work with no company
   * attached, and forcing one would make people invent it.
   */
  company_id   bigint      REFERENCES companies(id),
  deal_id      bigint      REFERENCES deals(id),
  title        text        NOT NULL,
  /*
   * A date, not a timestamp. "Due Thursday" is how people talk about this,
   * and a time would render differently for a colleague in another zone
   * while meaning the same thing.
   */
  due_on       date,
  assignee_id  bigint      REFERENCES users(id),
  created_by   bigint      REFERENCES users(id),
  completed_at timestamptz,
  completed_by bigint      REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);

ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_title_present;
ALTER TABLE tasks ADD CONSTRAINT tasks_title_present
  CHECK (length(btrim(title)) BETWEEN 1 AND 200);

/*
 * Completed means both columns, or neither. A completed_at with no
 * completed_by is a task nobody finished, which is not a state that should
 * be reachable.
 */
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_completion_is_whole;
ALTER TABLE tasks ADD CONSTRAINT tasks_completion_is_whole
  CHECK ((completed_at IS NULL) = (completed_by IS NULL));

-- The panel's read: this account's tasks, open ones first, soonest first.
CREATE INDEX IF NOT EXISTS tasks_company
  ON tasks (org_id, company_id, completed_at, due_on)
  WHERE deleted_at IS NULL;

-- "What is on my plate", which is the other question anybody asks of tasks.
CREATE INDEX IF NOT EXISTS tasks_assignee_open
  ON tasks (org_id, assignee_id, due_on)
  WHERE completed_at IS NULL AND deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tasks_isolation ON tasks;
CREATE POLICY tasks_isolation ON tasks
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());

GRANT SELECT, INSERT, UPDATE ON tasks TO crm_app;
GRANT USAGE, SELECT ON tasks_id_seq TO crm_app;

COMMENT ON TABLE tasks IS
  'Work somebody has committed to. Mutable, unlike activities: a task is reassigned, rescheduled and completed. Removal is a soft delete.';
COMMENT ON COLUMN tasks.due_on IS
  'A date rather than a timestamp: "due Thursday" means the same day in every timezone.';
