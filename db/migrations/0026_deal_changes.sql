-- Structured history begins here. Older activity subjects are prose, not a
-- reliable source of previous dates; inventing a backfill would invent facts.
CREATE TABLE deal_changes (
  id bigserial PRIMARY KEY,
  org_id bigint NOT NULL REFERENCES organisations(id),
  deal_id bigint NOT NULL REFERENCES deals(id),
  actor_id bigint REFERENCES users(id),
  old_stage_id bigint NOT NULL REFERENCES pipeline_stages(id),
  new_stage_id bigint NOT NULL REFERENCES pipeline_stages(id),
  -- Keep the labels as they were, even if a stage is renamed later.
  old_stage_name text NOT NULL,
  new_stage_name text NOT NULL,
  old_expected_close date,
  new_expected_close date,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX deal_changes_history ON deal_changes (org_id, deal_id, id DESC);
CREATE INDEX deal_changes_slippage ON deal_changes (org_id, changed_at DESC)
  WHERE new_expected_close > old_expected_close;
ALTER TABLE deal_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE deal_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY deal_changes_isolation ON deal_changes
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());
-- Only the trigger can append: the application cannot fabricate old dates,
-- rewrite an entry, or erase evidence of a postponement.
GRANT SELECT ON deal_changes TO crm_runtime;

CREATE FUNCTION app_record_deal_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO deal_changes (
    org_id, deal_id, actor_id, old_stage_id, new_stage_id,
    old_stage_name, new_stage_name, old_expected_close, new_expected_close
  )
  SELECT NEW.org_id, NEW.id,
         (SELECT m.user_id FROM memberships m
           WHERE m.org_id = NEW.org_id AND m.user_id = app_current_user_id()
             AND m.deleted_at IS NULL),
         OLD.stage_id, NEW.stage_id, old_stage.name, new_stage.name,
         OLD.expected_close, NEW.expected_close
    FROM pipeline_stages old_stage, pipeline_stages new_stage
   WHERE old_stage.id = OLD.stage_id AND new_stage.id = NEW.stage_id;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app_record_deal_change() FROM PUBLIC;
CREATE TRIGGER deals_record_change
  AFTER UPDATE ON deals FOR EACH ROW
  WHEN (OLD.stage_id IS DISTINCT FROM NEW.stage_id
     OR OLD.expected_close IS DISTINCT FROM NEW.expected_close)
  EXECUTE FUNCTION app_record_deal_change();
