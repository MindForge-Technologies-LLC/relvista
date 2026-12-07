-- Counting sibling owners is insufficient under MVCC: two transactions can
-- each see the owner the other is about to remove. Serialize on the parent
-- row before counting. Writing the row also forces a serialization failure
-- at REPEATABLE READ, where a lock alone would leave a stale snapshot.
CREATE OR REPLACE FUNCTION app_keep_one_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE organisations SET updated_at = updated_at WHERE id = OLD.org_id;

  IF NOT EXISTS (
    SELECT 1 FROM memberships
     WHERE org_id = OLD.org_id AND role = 'owner'
       AND deleted_at IS NULL AND id <> OLD.id
  ) THEN
    RAISE EXCEPTION 'an organisation must keep at least one owner'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
