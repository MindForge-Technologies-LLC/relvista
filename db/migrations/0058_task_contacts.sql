-- Tasks linked to a person, from the Twenty CRM comparison.
--
-- A task could name an account and a deal but not the person it is about,
-- so "call Ada back" lived on the account and Ada's own page never showed
-- it. Twenty links tasks to people as well as companies and opportunities.
-- One contact per task here — the common case — rather than a many-to-many
-- target table.
--
-- Nullable and additive: the live build keeps serving against it. When a
-- task has both an account and a contact, the application requires the
-- contact to belong to that account (lib/db/work-management.ts), so a task
-- cannot say "Northwind" and point at somebody from Contoso.
ALTER TABLE tasks ADD COLUMN contact_id bigint REFERENCES contacts(id);
CREATE INDEX tasks_contact ON tasks (org_id, contact_id) WHERE contact_id IS NOT NULL AND deleted_at IS NULL;
