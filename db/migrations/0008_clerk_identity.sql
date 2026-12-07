-- Hand identity to Clerk; keep tenancy here.
--
-- ## The split, and why it is this way round
--
-- Clerk owns who somebody is: sign-up, sign-in, passwords, social logins,
-- email verification, the profile. All of that is undifferentiated work this
-- product should not be writing.
--
-- This database keeps who may see what: organisations, memberships, roles,
-- and the row-level security built on them. That half stays because the
-- policies have to be able to *verify* it. A policy that trusted an
-- organisation id asserted by a token could not tell a forged claim from a
-- real one — the database would be enforcing a boundary it cannot check.
-- Membership stays a row, so `memberships` is the authority and a policy can
-- join against it.
--
-- So a request arrives with a Clerk user id, that id is resolved to a local
-- `users` row, and everything from there is unchanged.
--
-- ## What this replaces
--
-- `users.password_hash` and the `sessions` table stop being used. Neither is
-- dropped here. Dropping a column in the same change that stops writing it
-- means a rollback loses data that was still live minutes earlier, and the
-- password hashes are the one thing that cannot be regenerated. They are left
-- in place, unused, to be removed in their own migration once Clerk has been
-- running long enough to trust.

--------------------------------------------------------------------------------
-- The link
--------------------------------------------------------------------------------

ALTER TABLE users ADD COLUMN IF NOT EXISTS clerk_user_id text;

-- Clerk's ids look like `user_2abc…`. Checked loosely: the prefix is stable
-- enough to catch an email or a local id written here by mistake, and not so
-- tight that a future Clerk format breaks sign-in for everybody.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_clerk_id_shape;
ALTER TABLE users ADD CONSTRAINT users_clerk_id_shape
  CHECK (clerk_user_id IS NULL OR clerk_user_id ~ '^user_[A-Za-z0-9]{10,}$');

-- One Clerk identity maps to one local user. Partial, so a soft-deleted user
-- does not block the same person signing up again.
CREATE UNIQUE INDEX IF NOT EXISTS users_clerk_id_key
  ON users (clerk_user_id) WHERE clerk_user_id IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN users.clerk_user_id IS
  'The Clerk identity this row belongs to. Identity is Clerk''s; tenancy is ours.';

--------------------------------------------------------------------------------
-- Resolving a Clerk user to a local one
--
-- SECURITY DEFINER, for the reason every unscoped read here is: the request
-- has a Clerk id and nothing else, so there is no organisation, so no scope,
-- so an ordinary read of `users` matches nothing and the request looks like a
-- signed-out visitor.
--
-- Three cases, in order:
--
--   1. Already linked — the ordinary path, one indexed lookup.
--   2. A local user with that email and no Clerk id — link them. This is what
--      lets the seeded users, and anybody who existed before Clerk, keep
--      their organisation and their deals instead of arriving as a stranger.
--   3. Nobody — create the row. The organisation comes later, separately,
--      because a new person might be accepting an invitation rather than
--      starting their own.
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_resolve_clerk_user(
  p_clerk_id   text,
  p_email      text,
  p_name       text,
  p_avatar_url text
)
RETURNS TABLE (user_id bigint, email text, name text, avatar_url text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_id bigint;
BEGIN
  SELECT u.id INTO v_id
    FROM users u
   WHERE u.clerk_user_id = p_clerk_id AND u.deleted_at IS NULL;

  IF v_id IS NULL THEN
    /*
     * Claim by email.
     *
     * Only safe because Clerk is the one verifying the address. If this took
     * an unverified email it would be an account-takeover primitive: sign up
     * with somebody else's address and inherit their organisation. The
     * caller passes the primary verified address and nothing else.
     */
    UPDATE users u
       SET clerk_user_id = p_clerk_id,
           name = coalesce(nullif(btrim(p_name), ''), u.name),
           avatar_url = coalesce(p_avatar_url, u.avatar_url),
           updated_at = now()
     WHERE lower(u.email) = lower(p_email)
       AND u.clerk_user_id IS NULL
       AND u.deleted_at IS NULL
    RETURNING u.id INTO v_id;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO users (email, name, avatar_url, clerk_user_id, email_verified_at)
    VALUES (p_email,
            coalesce(nullif(btrim(p_name), ''), split_part(p_email, '@', 1)),
            p_avatar_url, p_clerk_id, now());
    v_id := currval(pg_get_serial_sequence('users', 'id'));
  ELSE
    -- Keep the profile fresh without making a write the common path care
    -- about: a name change in Clerk should show up here on the next request.
    UPDATE users
       SET name = coalesce(nullif(btrim(p_name), ''), name),
           avatar_url = coalesce(p_avatar_url, avatar_url),
           last_seen_at = now()
     WHERE id = v_id;
  END IF;

  RETURN QUERY
    SELECT u.id, u.email, u.name, u.avatar_url FROM users u WHERE u.id = v_id;
END
$fn$;

REVOKE ALL ON FUNCTION app_resolve_clerk_user(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_clerk_user(text, text, text, text) TO crm_app;

--------------------------------------------------------------------------------
-- A first organisation
--
-- Somebody who signs in through Clerk and belongs to nothing needs an
-- organisation before they can see a screen. Split from the resolve above
-- because the two are not the same event: an invited user resolves to a local
-- row and should join an existing organisation, not get one of their own.
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_create_first_organisation(
  p_user_id bigint,
  p_name    text,
  p_slug    text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_org bigint;
BEGIN
  -- Refuses if they already belong somewhere, so a double-submit or a retried
  -- request cannot leave somebody with two organisations and half their data
  -- in each.
  IF EXISTS (
    SELECT 1 FROM memberships WHERE user_id = p_user_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'user % already belongs to an organisation', p_user_id
      USING ERRCODE = 'unique_violation';
  END IF;

  INSERT INTO organisations (name, slug) VALUES (p_name, p_slug);
  v_org := currval(pg_get_serial_sequence('organisations', 'id'));

  INSERT INTO memberships (org_id, user_id, role) VALUES (v_org, p_user_id, 'owner');

  PERFORM set_config('app.current_org_id', v_org::text, true);
  PERFORM app_seed_default_pipeline(v_org);

  RETURN v_org;
END
$fn$;

REVOKE ALL ON FUNCTION app_create_first_organisation(bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_create_first_organisation(bigint, text, text) TO crm_app;

--------------------------------------------------------------------------------
-- The old password path
--
-- Left in place, unused. See the header: dropping a column in the same change
-- that stops writing it makes a rollback lossy, and these are the one thing
-- that cannot be regenerated.
--------------------------------------------------------------------------------

COMMENT ON COLUMN users.password_hash IS
  'Unused since 0008. Clerk owns passwords. Kept for rollback; drop in its own migration.';
COMMENT ON TABLE sessions IS
  'Unused since 0008. Clerk owns sessions. Kept for rollback; drop in its own migration.';
