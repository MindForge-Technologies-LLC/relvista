-- Teams, which the sidebar advertised for a long time and never had.
--
-- The prototype listed "Strategic AEs", "Mid Market" and "SDR Team" as
-- hardcoded links to nothing. They were removed rather than left pointing at
-- a placeholder; this is the feature they were pretending to be.
--
-- ## A team is a grouping of members, not a second tenancy
--
-- Everything a team can see, its members could already see: scope is the
-- organisation, and that does not change here. A team answers "who works
-- together and how is that group doing", which is a reporting and
-- assignment question rather than an access-control one.
--
-- Deliberately *not* a visibility boundary. Making one would mean every
-- query in the product gaining a second scope and every policy a second
-- clause, and a half-applied second boundary is worse than none — it reads
-- as private while leaking everywhere it was forgotten.

CREATE TABLE IF NOT EXISTS teams (
  id         bigserial PRIMARY KEY,
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  name       text        NOT NULL,
  -- The URL segment. /teams/<slug> has existed as a route since the
  -- prototype, so the slug is what keeps those addresses meaningful.
  slug       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_name_shape;
ALTER TABLE teams ADD CONSTRAINT teams_name_shape
  CHECK (btrim(name) <> '' AND length(name) <= 80);

ALTER TABLE teams DROP CONSTRAINT IF EXISTS teams_slug_shape;
ALTER TABLE teams ADD CONSTRAINT teams_slug_shape
  CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$');

/*
 * Unique per organisation, among the living.
 *
 * Partial on `deleted_at IS NULL` so a team that was archived frees its
 * name again — the same shape the rest of the schema uses, and the reason
 * the index is partial rather than a plain unique constraint.
 */
CREATE UNIQUE INDEX IF NOT EXISTS teams_slug_idx
  ON teams (org_id, slug) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS team_members (
  id         bigserial PRIMARY KEY,
  /*
   * Carried rather than joined for. The ordinary tenant policy then applies
   * to this table directly, instead of depending on `teams`' policy — a
   * policy that reads through another policy is harder to reason about and
   * slower, and this is the same call `notification_reads` made in 0013.
   */
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  team_id    bigint      NOT NULL REFERENCES teams(id),
  user_id    bigint      NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS team_members_unique_idx
  ON team_members (team_id, user_id) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS team_members_user_idx
  ON team_members (org_id, user_id) WHERE deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['teams', 'team_members'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE  ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (org_id = app_current_org_id())
         WITH CHECK (org_id = app_current_org_id())',
      t || '_isolation', t
    );
  END LOOP;
END
$rls$;

/*
 * No DELETE, here as everywhere. Removing somebody from a team sets
 * `deleted_at`, so "who was on this team in March" stays answerable and a
 * mis-click is reversible.
 */
GRANT SELECT, INSERT, UPDATE ON teams, team_members TO crm_app;
GRANT USAGE, SELECT ON teams_id_seq, team_members_id_seq TO crm_app;

COMMENT ON TABLE teams IS
  'A named group of members. Not a visibility boundary — scope is the organisation.';
COMMENT ON TABLE team_members IS
  'Who is on a team. Soft-deleted, so past composition stays answerable.';
