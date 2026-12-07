-- Store the question, never its answers. Counts and values are derived from
-- live deals so opening a saved report cannot show a stale pipeline total.
CREATE TABLE saved_reports (
  id bigserial PRIMARY KEY,
  org_id bigint NOT NULL REFERENCES organisations(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  filters jsonb NOT NULL CHECK (jsonb_typeof(filters) = 'object'),
  filter_version integer NOT NULL DEFAULT 1 CHECK (filter_version = 1),
  -- Optimistic concurrency keeps two editors from silently overwriting each
  -- other, including an archive racing with a filter edit.
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_by bigint NOT NULL REFERENCES users(id),
  updated_by bigint NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX saved_reports_live_idx ON saved_reports (org_id, updated_at DESC, id DESC)
  WHERE deleted_at IS NULL;
ALTER TABLE saved_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_reports_isolation ON saved_reports
  USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id());
GRANT SELECT, INSERT, UPDATE ON saved_reports TO crm_runtime;
GRANT USAGE, SELECT ON SEQUENCE saved_reports_id_seq TO crm_runtime;
-- Deliberately no DELETE: an archive retains the definition and authorship.
