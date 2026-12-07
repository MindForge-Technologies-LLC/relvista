-- Saved views and favorites, from the Twenty CRM comparison (17–18 November 2026).
--
-- ## Saved views
--
-- Every list in this product already keeps its filters, sort and search in
-- the URL, so a view is not a second query language — it is a named query
-- string for one list page, owned by the workspace or by one person. Twenty
-- calls the two "Workspace" and "Unlisted"; here they are 'workspace' and
-- 'private'. Storing the query rather than a parsed filter means a view
-- keeps working whatever filters the page learns later, and a view that
-- names a filter the page no longer has degrades to "that filter is ignored"
-- rather than an error.
--
-- Private views are hidden by the policy itself, not by the application:
-- another member's query cannot see them even if it forgets to filter.
--
-- ## Favorites
--
-- Personal shortcuts in the sidebar to a record or a view. Always private to
-- the person, again in the policy.
--
-- Both are soft-deleted like everything else here, so no DELETE grant.

CREATE TABLE saved_views (
  id          bigserial PRIMARY KEY,
  org_id      bigint NOT NULL REFERENCES organisations(id),
  path        text   NOT NULL CHECK (path IN ('/companies','/contacts','/opportunities','/tasks','/leads','/activities')),
  name        text   NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  query       text   NOT NULL DEFAULT '' CHECK (length(query) <= 2000 AND query !~ '^[?#]'),
  visibility  text   NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('workspace','private')),
  created_by  bigint NOT NULL REFERENCES users(id),
  revision    integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE INDEX saved_views_path ON saved_views (org_id, path) WHERE deleted_at IS NULL;

CREATE TABLE favorites (
  id          bigserial PRIMARY KEY,
  org_id      bigint NOT NULL REFERENCES organisations(id),
  user_id     bigint NOT NULL REFERENCES users(id),
  kind        text   NOT NULL CHECK (kind IN ('company','contact','deal','task','view')),
  target_id   bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
-- One live favorite per person and target; re-adding after removal inserts a
-- fresh row, so history of what was pinned is kept rather than rewritten.
CREATE UNIQUE INDEX favorites_live ON favorites (org_id, user_id, kind, target_id) WHERE deleted_at IS NULL;

ALTER TABLE saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_views FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_views_isolation ON saved_views
  USING (org_id = app_current_org_id()
         AND (visibility = 'workspace' OR created_by = app_current_user_id()))
  WITH CHECK (org_id = app_current_org_id()
              AND (visibility = 'workspace' OR created_by = app_current_user_id()));

ALTER TABLE favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE favorites FORCE ROW LEVEL SECURITY;
CREATE POLICY favorites_isolation ON favorites
  USING (org_id = app_current_org_id() AND user_id = app_current_user_id())
  WITH CHECK (org_id = app_current_org_id() AND user_id = app_current_user_id());

GRANT SELECT, INSERT, UPDATE ON saved_views, favorites TO crm_runtime;
GRANT USAGE, SELECT ON saved_views_id_seq, favorites_id_seq TO crm_runtime;

CREATE TRIGGER saved_views_revision BEFORE UPDATE ON saved_views
  FOR EACH ROW EXECUTE FUNCTION app_bump_record_revision();
CREATE TRIGGER saved_views_audit AFTER INSERT OR UPDATE ON saved_views
  FOR EACH ROW EXECUTE FUNCTION app_record_audit('path,name,query,visibility,deleted_at');
