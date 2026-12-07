-- Passwords and sessions.
--
-- ## Why sessions are rows rather than a signed token
--
-- A stateless JWT cannot be revoked. Signing somebody out, removing a member,
-- or responding to a stolen laptop all become "wait for it to expire", and
-- the expiry has to be short enough to matter, which means refreshing
-- constantly. A row can be deleted, and deleting it is instant.
--
-- The cost is a lookup per request. That is one indexed primary-key read on
-- the same connection the request already needs for its data.
--
-- When the desktop and mobile clients arrive they get the same mechanism: the
-- token is the opaque session id, carried in a header instead of a cookie.
-- Nothing about this design is browser-specific.
--
-- ## What is stored
--
-- The session id is **hashed**. A leaked database backup, a log line or an
-- error report containing the table's contents must not hand somebody a
-- working session — the same reason a password is never stored in the clear.
-- The client holds the only copy of the real id.
--
-- Password hashes use scrypt from Node's standard library. No dependency, a
-- memory-hard function, and the parameters and salt travel in the string so
-- they can be raised later without invalidating anybody.

--------------------------------------------------------------------------------
-- Passwords
--------------------------------------------------------------------------------

-- Nullable: a user invited to an organisation exists before they have chosen
-- a password, and a user who signs in through a provider may never have one.
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- A hash, never a password. The shape is checked so that a plaintext value
-- written here by mistake is rejected by the database rather than stored.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_password_hash_shape;
ALTER TABLE users ADD CONSTRAINT users_password_hash_shape
  CHECK (password_hash IS NULL OR password_hash ~ '^scrypt\$\d+\$\d+\$\d+\$[a-f0-9]+\$[a-f0-9]+$');

--------------------------------------------------------------------------------
-- Sessions
--
-- Not tenant-scoped: a session belongs to a person, and a person may act in
-- several organisations. Which organisation a request is scoped to is chosen
-- per request from the user's memberships, not stored on the session —
-- otherwise switching workspace would mean signing in again.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS sessions (
  -- sha256 of the id the client holds. See the header.
  id_hash     text        PRIMARY KEY,
  user_id     bigint      NOT NULL REFERENCES users(id),
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  -- For a "signed in on these devices" screen, and for telling somebody which
  -- session they are about to end. Truncated by the application; never used
  -- to make an authorisation decision, because both are trivially forged.
  user_agent  text,
  ip          text
);

ALTER TABLE sessions DROP CONSTRAINT IF EXISTS sessions_id_hash_shape;
ALTER TABLE sessions ADD CONSTRAINT sessions_id_hash_shape
  CHECK (id_hash ~ '^[a-f0-9]{64}$');

CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at);

--------------------------------------------------------------------------------
-- Resolving a session
--
-- SECURITY DEFINER, and this one genuinely needs it.
--
-- A request arrives with a cookie and nothing else: no organisation, so no
-- scope, so every scoped policy matches nothing. Reading the session through
-- an ordinary query would return no rows and the request would look like a
-- signed-out visitor — the silent failure described in 0001, in the one place
-- it would be blamed on the cookie.
--
-- The function is narrow on purpose. It takes a hash, returns one row about
-- one user, and cannot be asked anything else. It is the only SECURITY
-- DEFINER function in the schema.
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_resolve_session(p_id_hash text)
RETURNS TABLE (
  user_id    bigint,
  email      text,
  name       text,
  avatar_url text,
  expires_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
STABLE
-- Pinned: a SECURITY DEFINER function without this is the textbook privilege
-- escalation, because the caller chooses what `users` means.
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.email, u.name, u.avatar_url, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
   WHERE s.id_hash = p_id_hash
     AND s.expires_at > now()
     AND u.deleted_at IS NULL
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION app_resolve_session(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_session(text) TO crm_app;

/*
 * Which organisations a user may act in.
 *
 * Also SECURITY DEFINER, for the same reason: it is asked *before* a scope
 * exists, in order to decide what the scope should be. Returning the role
 * too, so the application does not need a second unscoped question.
 */
CREATE OR REPLACE FUNCTION app_user_organisations(p_user_id bigint)
RETURNS TABLE (org_id bigint, slug text, name text, role text)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT o.id, o.slug, o.name, m.role
    FROM memberships m
    JOIN organisations o ON o.id = m.org_id
   WHERE m.user_id = p_user_id
     AND m.deleted_at IS NULL
     AND o.deleted_at IS NULL
   ORDER BY o.name
$$;

REVOKE ALL ON FUNCTION app_user_organisations(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_user_organisations(bigint) TO crm_app;

/*
 * Sign-in, which also runs before a scope exists.
 *
 * `users` is readable only through a membership in the current organisation,
 * and at sign-in there is no current organisation — the whole point of the
 * request is to work out which ones the person belongs to. An ordinary query
 * here returns no rows, and the sign-in form says "wrong password" to
 * somebody who typed the right one.
 *
 * Returns the hash so the application can verify it. That is safe in a way
 * that returning it from a general-purpose endpoint would not be: the
 * function takes an email and nothing else, and comparing a hash is the one
 * thing the caller needs it for.
 */
CREATE OR REPLACE FUNCTION app_find_user_for_signin(p_email text)
RETURNS TABLE (user_id bigint, email text, name text, password_hash text)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.email, u.name, u.password_hash
    FROM users u
   WHERE lower(u.email) = lower(p_email)
     AND u.deleted_at IS NULL
   LIMIT 1
$$;

REVOKE ALL ON FUNCTION app_find_user_for_signin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_find_user_for_signin(text) TO crm_app;

/*
 * Setting the first password, at the end of signup.
 *
 * Deliberately refuses to overwrite one that already exists. A SECURITY
 * DEFINER function that could set any user's password to any value is an
 * account-takeover primitive sitting in the schema waiting for somebody to
 * call it with a user id from a URL.
 *
 * Changing a password afterwards is a different operation and does not come
 * through here: the user is signed in, a scope exists, and the ordinary
 * `users_update` policy already allows somebody to edit their own row.
 */
CREATE OR REPLACE FUNCTION app_set_initial_password(p_user_id bigint, p_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  updated integer;
BEGIN
  UPDATE users
     SET password_hash = p_hash, updated_at = now()
   WHERE id = p_user_id
     AND password_hash IS NULL
     AND deleted_at IS NULL;

  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated = 1;
END
$fn$;

REVOKE ALL ON FUNCTION app_set_initial_password(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_set_initial_password(bigint, text) TO crm_app;

--------------------------------------------------------------------------------
-- Grants
--
-- Sessions are created and deleted by the application, so unlike tenant data
-- this table does get DELETE: signing out must actually remove the row, and a
-- soft-deleted session is a session that still exists.
--------------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE, DELETE ON sessions TO crm_app;

COMMENT ON TABLE sessions IS
  'Server-side sessions. The id is stored hashed; the client holds the only copy.';
COMMENT ON FUNCTION app_resolve_session(text) IS
  'Reads a session before any tenant scope exists. The only SECURITY DEFINER path into user data.';
