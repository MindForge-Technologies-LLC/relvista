-- Organisations, people, and the isolation between them.
--
-- ## Why this is the first migration, and why it is not an afterthought
--
-- Every row in this product belongs to exactly one organisation, and no query
-- anywhere should be able to read across that boundary. That is a property of
-- the database or it is not a property at all: an application that filters by
-- `org_id` in every handler is one forgotten WHERE clause away from showing
-- one customer another customer's pipeline.
--
-- So isolation lives in row-level security, and the application connects as a
-- role that cannot bypass it. The cost of designing this in now is one
-- migration. The cost of retrofitting it is every query in the product, under
-- the knowledge that a miss is a breach.
--
-- ## ENABLE and FORCE, both
--
-- `ENABLE ROW LEVEL SECURITY` exempts the table owner. The migrator owns
-- these tables, so without `FORCE` a policy would be silently skipped for the
-- very role that runs the seeds and the tests — and the tests would pass
-- while proving nothing.
--
-- ## The scope comes from a transaction-local setting
--
-- `app.current_org_id` is set with `set_config(..., true)` inside each
-- transaction, so it cannot leak between pooled connections. Every policy
-- reads it through `app_current_org_id()`.
--
-- With no scope set, that function returns NULL, and `org_id = NULL` is NULL
-- rather than false — so an unscoped read matches nothing and *reports
-- success*. That silence is the trap: it looks like an empty account rather
-- than a missing scope. Anything that must legitimately run without a tenant
-- (a cron sweep, a token lookup) gets a SECURITY DEFINER function written for
-- it on purpose, never a direct query.

--------------------------------------------------------------------------------
-- Session scope
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_current_org_id()
RETURNS bigint
LANGUAGE sql
STABLE
-- Pinned: without it, a caller could put a schema of their own in front of
-- pg_catalog and change what the comparison operators mean.
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(current_setting('app.current_org_id', true), '')::bigint
$$;

COMMENT ON FUNCTION app_current_org_id() IS
  'The organisation this transaction is scoped to, or NULL when unscoped.';

CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS bigint
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::bigint
$$;

COMMENT ON FUNCTION app_current_user_id() IS
  'The signed-in user, for row-level checks that depend on who is asking.';

--------------------------------------------------------------------------------
-- Organisations
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS organisations (
  id         bigserial PRIMARY KEY,
  name       text        NOT NULL,
  -- The URL segment. Stable once issued: it ends up in links people bookmark
  -- and in links they send each other.
  slug       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE organisations DROP CONSTRAINT IF EXISTS organisations_name_present;
ALTER TABLE organisations ADD CONSTRAINT organisations_name_present
  CHECK (length(btrim(name)) BETWEEN 1 AND 200);

-- Lowercase, digits and hyphens. Decided here rather than in a Zod schema
-- because a slug that reaches the table by any other path is still a URL.
ALTER TABLE organisations DROP CONSTRAINT IF EXISTS organisations_slug_shape;
ALTER TABLE organisations ADD CONSTRAINT organisations_slug_shape
  CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$');

-- Partial, so a deleted organisation does not hold its slug hostage for ever.
CREATE UNIQUE INDEX IF NOT EXISTS organisations_slug_key
  ON organisations (slug) WHERE deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Users
--
-- A person, not a membership. One human with one login may belong to several
-- organisations, which is ordinary in this market: an agency's rep sits in
-- their own workspace and in a client's.
--
-- This table is therefore NOT tenant-scoped and carries no RLS policy keyed
-- on org. Access to it is through `memberships`.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id         bigserial PRIMARY KEY,
  email      text        NOT NULL,
  name       text        NOT NULL,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_shape;
ALTER TABLE users ADD CONSTRAINT users_email_shape
  CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$');

-- Case-insensitive: nobody thinks of Sam@ and sam@ as two accounts, and
-- letting both exist is how a password reset goes to the wrong row.
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key
  ON users (lower(email)) WHERE deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Memberships
--
-- The join between a person and an organisation, and the only place a role
-- is recorded. A user with no membership row sees nothing, which is the
-- correct default for a system where the absence of a grant must deny.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS memberships (
  id         bigserial PRIMARY KEY,
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  user_id    bigint      NOT NULL REFERENCES users(id),
  /*
   * owner  — billing, deletion, everything
   * admin  — manage people and settings, no billing
   * member — ordinary sales user
   * viewer — read only, for a manager who should not edit records
   */
  role       text        NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('owner', 'admin', 'member', 'viewer'));

CREATE UNIQUE INDEX IF NOT EXISTS memberships_unique
  ON memberships (org_id, user_id) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS memberships_user_idx
  ON memberships (user_id) WHERE deleted_at IS NULL;

/*
 * Every organisation keeps at least one owner.
 *
 * Enforced as a trigger rather than a constraint because the rule spans rows:
 * no single row is invalid, but the last owner leaving makes the organisation
 * unadministrable, and recovering from that is a support ticket and a manual
 * UPDATE. Refusing the write is cheaper than both.
 */
CREATE OR REPLACE FUNCTION app_keep_one_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  owners integer;
BEGIN
  SELECT count(*) INTO owners
    FROM memberships
   WHERE org_id = OLD.org_id
     AND role = 'owner'
     AND deleted_at IS NULL
     AND id <> OLD.id;

  IF owners = 0 THEN
    RAISE EXCEPTION 'an organisation must keep at least one owner'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS memberships_keep_one_owner ON memberships;
CREATE TRIGGER memberships_keep_one_owner
  BEFORE UPDATE ON memberships
  FOR EACH ROW
  WHEN (OLD.role = 'owner' AND (NEW.role <> 'owner' OR NEW.deleted_at IS NOT NULL))
  EXECUTE FUNCTION app_keep_one_owner();

--------------------------------------------------------------------------------
-- Isolation
--------------------------------------------------------------------------------

ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisations FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS organisations_isolation ON organisations;
CREATE POLICY organisations_isolation ON organisations
  USING (id = app_current_org_id())
  WITH CHECK (id = app_current_org_id());

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS memberships_isolation ON memberships;
CREATE POLICY memberships_isolation ON memberships
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());

/*
 * `users` is scoped by who you share an organisation with, not by a column.
 *
 * A user row is reachable when the current scope has a membership for it.
 * That means a rep can see their colleagues and nobody else — and it falls
 * closed with no scope, because the EXISTS matches nothing.
 */
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_visible_to_colleagues ON users;
CREATE POLICY users_visible_to_colleagues ON users
  USING (
    EXISTS (
      SELECT 1 FROM memberships m
       WHERE m.user_id = users.id
         AND m.org_id = app_current_org_id()
         AND m.deleted_at IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM memberships m
       WHERE m.user_id = users.id
         AND m.org_id = app_current_org_id()
         AND m.deleted_at IS NULL
    )
  );

--------------------------------------------------------------------------------
-- Grants
--
-- The application role is not a superuser and owns nothing, so RLS applies to
-- it. No DELETE anywhere: these rows are soft-deleted, because a membership
-- that vanishes takes the audit question "who had access in March" with it.
--------------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO crm_app;
GRANT SELECT, INSERT, UPDATE ON organisations, users, memberships TO crm_app;
GRANT USAGE, SELECT ON
  organisations_id_seq, users_id_seq, memberships_id_seq TO crm_app;

GRANT EXECUTE ON FUNCTION app_current_org_id()  TO crm_app;
GRANT EXECUTE ON FUNCTION app_current_user_id() TO crm_app;

COMMENT ON TABLE organisations IS 'A tenant. Every scoped row belongs to exactly one.';
COMMENT ON TABLE users IS 'A person. May belong to several organisations.';
COMMENT ON TABLE memberships IS 'The join, and the only place a role is recorded.';
