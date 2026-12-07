-- A real batch identity avoids guessing from matching subjects or timestamps.
-- Old append-only entries stay untouched; new imports can be folded for display.
ALTER TABLE activities ADD COLUMN import_batch_id uuid;
CREATE INDEX activities_import_batch ON activities(org_id, import_batch_id) WHERE import_batch_id IS NOT NULL;
