-- Cursor advancement and imported changes commit together. Generation markers
-- prevent a partial initial/resync page from incorrectly deleting older items.
ALTER TABLE mailbox_connections ADD COLUMN sync_state jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE mailbox_items ADD COLUMN sync_generation text;
