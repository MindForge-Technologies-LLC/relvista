-- Fix "column reference \"name\" is ambiguous" in app_resolve_clerk_user.
--
-- ## What went wrong
--
-- The function is declared `RETURNS TABLE (user_id bigint, email text,
-- name text, avatar_url text)`. In plpgsql those are OUT parameters, and they
-- are in scope for the whole body — so inside
--
--     UPDATE users SET name = coalesce(nullif(btrim(p_name), ''), name)
--
-- the bare `name` could mean the column or the OUT parameter, and Postgres
-- refuses to guess:
--
--     column reference "name" is ambiguous
--
-- It only fired on the paths that reach that statement, so the two tests
-- covering a *new* user passed and the three covering a returning or claimed
-- one did not. A function can be half-broken in exactly the shape of its
-- branches.
--
-- ## The fix
--
-- `#variable_conflict use_column` tells plpgsql that an ambiguous name is the
-- column, which is what every statement in this body means. The alternative —
-- renaming the OUT parameters — would change the result column names that
-- `lib/db/client.ts` maps, for the sake of a problem the directive solves in
-- one line.
--
-- Every reference is qualified as well, so the directive is a belt and not
-- the only thing holding it up.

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
#variable_conflict use_column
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
     * Safe only because Clerk has verified the address — the caller passes
     * the primary verified one and nothing else. An unverified address here
     * would be an account-takeover primitive: sign up as somebody else and
     * inherit their organisation.
     *
     * The `clerk_user_id IS NULL` guard is what stops a second Clerk identity
     * taking over an address that is already linked. That row is left alone
     * and the insert below gives the newcomer their own, where the unique
     * index on the email then refuses it.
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
    -- Qualified, so this does not depend on the directive above.
    UPDATE users u
       SET name = coalesce(nullif(btrim(p_name), ''), u.name),
           avatar_url = coalesce(p_avatar_url, u.avatar_url),
           last_seen_at = now()
     WHERE u.id = v_id;
  END IF;

  RETURN QUERY
    SELECT u.id, u.email, u.name, u.avatar_url FROM users u WHERE u.id = v_id;
END
$fn$;

REVOKE ALL ON FUNCTION app_resolve_clerk_user(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_clerk_user(text, text, text, text) TO crm_app;
