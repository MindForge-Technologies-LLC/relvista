-- Make signing up possible.
--
-- ## The bug this fixes
--
-- 0001 gave `organisations`, `users` and `memberships` a single policy each,
-- covering every command:
--
--     USING (id = app_current_org_id()) WITH CHECK (id = app_current_org_id())
--
-- Correct for reads. Fatal for the one write that has to happen before any
-- scope exists. Creating an organisation failed with
--
--     new row violates row-level security policy for table "organisations"
--
-- because the WITH CHECK compares the new row's id against a scope that
-- cannot be set to an organisation that does not exist yet. The same applied
-- to the first user: `users` is visible through a membership, and at signup
-- there is no membership to be visible through.
--
-- `FORCE ROW LEVEL SECURITY` means this bites the migrator too, so there was
-- no role on the system that could create a tenant. Signup was impossible and
-- the seed script was the thing that found it.
--
-- ## The fix, and why it is not a hole
--
-- Policies are split per command. Reads and updates keep the strict scope
-- check from 0001. INSERT is permitted without one.
--
-- That is safe because creating a row exposes nothing: a new organisation is
-- empty by definition, and a new user has no memberships and therefore
-- reaches no data. The dangerous direction is reading across a tenant
-- boundary, and every SELECT policy below still refuses it.
--
-- The alternative — a SECURITY DEFINER function owned by a role with
-- BYPASSRLS — would work, and is the right tool when a write has to see
-- across tenants. This one does not. A narrower mechanism is the better
-- answer when it fits, because BYPASSRLS anywhere near the signup path is a
-- thing somebody will later reuse for something that should not have it.
--
-- `memberships` keeps its scope check on INSERT: by the time the first
-- membership is written the organisation exists, so the caller can set the
-- scope to it. Leaving that one open would let a member of one organisation
-- grant themselves a membership in another, which is the actual escalation.

--------------------------------------------------------------------------------
-- organisations
--------------------------------------------------------------------------------

DROP POLICY IF EXISTS organisations_isolation ON organisations;

CREATE POLICY organisations_read ON organisations
  FOR SELECT USING (id = app_current_org_id());

CREATE POLICY organisations_update ON organisations
  FOR UPDATE USING (id = app_current_org_id())
          WITH CHECK (id = app_current_org_id());

-- Signup. An organisation with nothing in it discloses nothing.
CREATE POLICY organisations_create ON organisations
  FOR INSERT WITH CHECK (true);

--------------------------------------------------------------------------------
-- users
--------------------------------------------------------------------------------

DROP POLICY IF EXISTS users_visible_to_colleagues ON users;

CREATE POLICY users_read ON users
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM memberships m
       WHERE m.user_id = users.id
         AND m.org_id = app_current_org_id()
         AND m.deleted_at IS NULL
    )
  );

/*
 * You may edit yourself, or a colleague if you share an organisation.
 *
 * Who may edit *whom* beyond that is a role question, enforced above the
 * database where the role is known. This policy draws the outer boundary:
 * never somebody you share no organisation with.
 */
CREATE POLICY users_update ON users
  FOR UPDATE USING (
    id = app_current_user_id()
    OR EXISTS (
      SELECT 1 FROM memberships m
       WHERE m.user_id = users.id
         AND m.org_id = app_current_org_id()
         AND m.deleted_at IS NULL
    )
  )
  WITH CHECK (
    id = app_current_user_id()
    OR EXISTS (
      SELECT 1 FROM memberships m
       WHERE m.user_id = users.id
         AND m.org_id = app_current_org_id()
         AND m.deleted_at IS NULL
    )
  );

-- Signup, and invitation acceptance for somebody with no account yet. A user
-- row on its own reaches nothing; the membership is what grants access.
CREATE POLICY users_create ON users
  FOR INSERT WITH CHECK (true);

--------------------------------------------------------------------------------
-- memberships
--
-- Unchanged in substance: still scoped on every command, including INSERT.
-- Split only so the three tables read the same way.
--------------------------------------------------------------------------------

DROP POLICY IF EXISTS memberships_isolation ON memberships;

CREATE POLICY memberships_read ON memberships
  FOR SELECT USING (org_id = app_current_org_id());

CREATE POLICY memberships_update ON memberships
  FOR UPDATE USING (org_id = app_current_org_id())
          WITH CHECK (org_id = app_current_org_id());

-- Scoped on purpose. An open INSERT here would let a member of one
-- organisation grant themselves a membership in another, which is the
-- escalation the whole scheme exists to prevent.
CREATE POLICY memberships_create ON memberships
  FOR INSERT WITH CHECK (org_id = app_current_org_id());

COMMENT ON POLICY organisations_create ON organisations IS
  'Signup. An empty organisation discloses nothing; reads stay scoped.';
COMMENT ON POLICY memberships_create ON memberships IS
  'Scoped deliberately: an open insert here would be privilege escalation.';
