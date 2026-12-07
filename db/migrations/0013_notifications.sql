-- Notifications, from events that actually happened.
--
-- The bell showed five rows out of `data/notifications.ts` — the same five to
-- everybody, about companies like "microsoft" that no account contained. Read
-- state lived in a Zustand store, so marking one read lasted until reload.
--
-- ## Two tables, not one
--
-- A notification is often addressed to the whole organisation ("a deal moved
-- to Closed Won"), and "read" is per person. Putting `read_at` on the
-- notification would make one person's click mark it read for the team.
-- Writing one row per member per event instead would multiply every event by
-- the headcount, and still need backfilling whenever somebody joins.
--
-- So `notifications` is the event and `notification_reads` records who has
-- seen it. `user_id IS NULL` means the whole organisation.
--
-- ## Append-only, like activities
--
-- SELECT and INSERT are granted; UPDATE and DELETE are not. Marking something
-- read is an insert into `notification_reads`, which also means un-reading is
-- not a feature rather than a bug — and nobody can quietly rewrite what the
-- team was told.

CREATE TABLE IF NOT EXISTS notifications (
  id         bigserial PRIMARY KEY,
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  /* NULL addresses the whole organisation. */
  user_id    bigint      REFERENCES users(id),
  /* Who caused it, if a person did. */
  actor_id   bigint      REFERENCES users(id),
  kind       text        NOT NULL,
  message    text        NOT NULL,
  /* An excerpt worth showing under the message — a note, a comment. */
  quote      text,
  company_id bigint      REFERENCES companies(id),
  deal_id    bigint      REFERENCES deals(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_kind_known;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_known
  CHECK (kind IN ('mention', 'stage', 'alert', 'update', 'invite'));

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_message_present;
ALTER TABLE notifications ADD CONSTRAINT notifications_message_present
  CHECK (length(btrim(message)) BETWEEN 1 AND 500);

-- The feed query: this organisation's, newest first.
CREATE INDEX IF NOT EXISTS notifications_org_recent
  ON notifications (org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_reads (
  org_id          bigint      NOT NULL REFERENCES organisations(id),
  notification_id bigint      NOT NULL REFERENCES notifications(id),
  user_id         bigint      NOT NULL REFERENCES users(id),
  read_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);

-- `org_id` is carried here as well so the ordinary tenant policy applies.
-- Joining to notifications to find the tenant would make the policy depend on
-- another table's policy, which is harder to reason about and slower.
CREATE INDEX IF NOT EXISTS notification_reads_user
  ON notification_reads (user_id, notification_id);

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notifications', 'notification_reads'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE  ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (org_id = app_current_org_id())
         WITH CHECK (org_id = app_current_org_id())',
      t || '_isolation', t
    );
  END LOOP;
END
$rls$;

GRANT SELECT, INSERT ON notifications, notification_reads TO crm_app;
GRANT USAGE, SELECT ON notifications_id_seq TO crm_app;

COMMENT ON TABLE notifications IS
  'Events worth telling somebody about. Append-only: SELECT and INSERT are granted, UPDATE and DELETE are not.';
COMMENT ON COLUMN notifications.user_id IS
  'The person it is for, or NULL for the whole organisation.';
COMMENT ON TABLE notification_reads IS
  'Who has seen which notification. Separate from the event because one event is read by many people independently.';
