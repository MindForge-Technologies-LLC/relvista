-- Existing integrations can insert a completed task by timestamp. Preserve
-- that evidence instead of clearing it because status has its default value.
CREATE OR REPLACE FUNCTION app_task_workflow() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.completed_at IS NOT NULL AND NEW.status = 'todo' THEN
    NEW.status := 'done';
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status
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

-- Account changes belong in the same admin trail as contacts and work.
-- Deal stage/value snapshots still live in deal_changes for reporting;
-- this trail additionally records identity, assignment and archive changes.
CREATE TRIGGER companies_audit AFTER INSERT OR UPDATE ON companies FOR EACH ROW
  EXECUTE FUNCTION app_record_audit('name,domain,industry,size,owner_id,deleted_at');
CREATE TRIGGER deals_audit AFTER INSERT OR UPDATE ON deals FOR EACH ROW
  EXECUTE FUNCTION app_record_audit('name,company_id,pipeline_id,stage_id,owner_id,value_minor,currency,expected_close_on,deleted_at');
