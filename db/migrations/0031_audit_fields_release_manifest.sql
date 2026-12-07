-- The release checker needs only filenames and hashes, not direct ledger
-- access. Keep this explicit unscoped read as narrow as the signup helpers.
REVOKE SELECT ON schema_migrations FROM crm_runtime;
CREATE FUNCTION app_release_manifest() RETURNS TABLE(filename text, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT filename, sha256 FROM public.schema_migrations ORDER BY filename
$$;
REVOKE ALL ON FUNCTION app_release_manifest() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_release_manifest() TO crm_runtime;

-- Use the actual account segment and deal close-date columns. An allowlist
-- deliberately ignores unknown keys, so omissions need an explicit correction.
DROP TRIGGER companies_audit ON companies;
CREATE TRIGGER companies_audit AFTER INSERT OR UPDATE ON companies FOR EACH ROW
  EXECUTE FUNCTION app_record_audit('name,domain,segment,owner_id,logo_url,deleted_at');
DROP TRIGGER deals_audit ON deals;
CREATE TRIGGER deals_audit AFTER INSERT OR UPDATE ON deals FOR EACH ROW
  EXECUTE FUNCTION app_record_audit('name,company_id,pipeline_id,stage_id,owner_id,value_minor,currency,probability,expected_close,closed_at,deleted_at');
