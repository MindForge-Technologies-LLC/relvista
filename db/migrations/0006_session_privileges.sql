-- Take the sessions table away from the application role.
--
-- ## What the test caught
--
-- 0005 created `sessions` with no row-level security and granted the
-- application SELECT, INSERT, UPDATE and DELETE on it. The isolation suite
-- discovers tables from the catalog rather than from a list, so it failed
-- immediately:
--
--     sessions: row-level security: expected { enabled: false, forced: false }
--       to match { enabled: true, forced: true }
--
-- That is the test doing its job. The tempting fix is to add `sessions` to
-- the exclusion list beside `users` and move on. Exclusions are how a rule
-- like "every table is protected" quietly stops being true, and the next
-- table added without a policy would have been excluded by whoever was
-- following the pattern.
--
-- ## Why a policy is the wrong shape here
--
-- `sessions` is not tenant data. It belongs to a person, and the one write
-- that matters happens at sign-in, before any scope exists — a policy keyed
-- on the current user cannot be satisfied at the moment the session that
-- establishes the current user is being created.
--
-- So instead of a policy the application cannot satisfy, the application
-- loses direct access to the table altogether. Every path goes through a
-- narrow SECURITY DEFINER function, row-level security is enabled with no
-- permissive policy, and a future `GRANT SELECT` added by mistake still
-- reads nothing.
--
-- The stored value is a sha256 of the id the client holds, so even a full
-- dump of this table grants nobody a session. This is the layer under that.

--------------------------------------------------------------------------------
-- No direct access
--------------------------------------------------------------------------------

REVOKE ALL ON sessions FROM crm_app;

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE  ROW LEVEL SECURITY;

/*
 * A policy that denies everything.
 *
 * With RLS enabled and no policy at all, Postgres denies by default — which
 * is the behaviour we want, but it reads as an oversight to anybody auditing
 * the schema later. Saying it explicitly means the next person can tell the
 * difference between "deliberately closed" and "somebody forgot".
 */
DROP POLICY IF EXISTS sessions_no_direct_access ON sessions;
CREATE POLICY sessions_no_direct_access ON sessions
  USING (false) WITH CHECK (false);

COMMENT ON POLICY sessions_no_direct_access ON sessions IS
  'Deliberate. All access goes through the SECURITY DEFINER functions below.';

--------------------------------------------------------------------------------
-- The only ways in
--
-- Each takes exactly what it needs and returns exactly what the caller must
-- have. None of them accepts a user id from the caller except `create`,
-- which is called immediately after a password has been verified.
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_create_session(
  p_id_hash    text,
  p_user_id    bigint,
  p_expires_at timestamptz,
  p_user_agent text,
  p_ip         text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  INSERT INTO sessions (id_hash, user_id, expires_at, user_agent, ip)
  VALUES (p_id_hash, p_user_id, p_expires_at, p_user_agent, p_ip)
$$;

/*
 * Deleting by hash alone is safe: the hash is the secret. Somebody who can
 * supply it already holds the session they are ending.
 */
CREATE OR REPLACE FUNCTION app_delete_session(p_id_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  DELETE FROM sessions WHERE id_hash = p_id_hash
$$;

CREATE OR REPLACE FUNCTION app_touch_session(p_id_hash text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  UPDATE sessions SET last_used_at = now() WHERE id_hash = p_id_hash
$$;

/*
 * Signing out everywhere, and the list behind a "your devices" screen.
 *
 * These take a user id, so they are the two that could be abused if the
 * caller chose it freely. The application only ever passes the id from the
 * session it has already resolved; the functions are narrow enough that
 * there is nothing else to get from them.
 */
CREATE OR REPLACE FUNCTION app_delete_user_sessions(p_user_id bigint)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  DELETE FROM sessions WHERE user_id = p_user_id
$$;

CREATE OR REPLACE FUNCTION app_list_user_sessions(p_user_id bigint)
RETURNS TABLE (
  id_hash      text,
  created_at   timestamptz,
  last_used_at timestamptz,
  expires_at   timestamptz,
  user_agent   text,
  ip           text
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT s.id_hash, s.created_at, s.last_used_at, s.expires_at, s.user_agent, s.ip
    FROM sessions s
   WHERE s.user_id = p_user_id AND s.expires_at > now()
   ORDER BY s.last_used_at DESC
$$;

/*
 * Expired rows, swept by a job. Nothing reads them — `app_resolve_session`
 * already filters on `expires_at` — but a table that only grows is a table
 * that eventually costs something.
 */
CREATE OR REPLACE FUNCTION app_purge_expired_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  removed integer;
BEGIN
  DELETE FROM sessions WHERE expires_at < now();
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$fn$;

DO $grants$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'app_create_session(text, bigint, timestamptz, text, text)',
    'app_delete_session(text)',
    'app_touch_session(text)',
    'app_delete_user_sessions(bigint)',
    'app_list_user_sessions(bigint)',
    'app_purge_expired_sessions()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO crm_app', fn);
  END LOOP;
END
$grants$;
