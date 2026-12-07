-- A lock serializes writers, but cannot tell whether their forms are stale.
-- Increment on every write, including bulk assignment, archive and board moves,
-- so none of those paths can accidentally leave an old edit token valid.
ALTER TABLE companies ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE deals ADD COLUMN revision integer NOT NULL DEFAULT 1;
CREATE FUNCTION app_bump_record_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.revision := OLD.revision + 1;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app_bump_record_revision() FROM PUBLIC;
CREATE TRIGGER companies_revision BEFORE UPDATE ON companies
FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER deals_revision BEFORE UPDATE ON deals
FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
