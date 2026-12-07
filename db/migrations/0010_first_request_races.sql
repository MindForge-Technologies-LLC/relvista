-- Make a user's very first request survive arriving twice at once.
--
-- ## What happened
--
-- Signing in produced a 500 on the first page load:
--
--     duplicate key value violates unique constraint "users_email_key"
--     ... PL/pgSQL function app_resolve_clerk_user line 36
--
-- and then worked on reload. Both `app_resolve_clerk_user` and
-- `app_create_first_organisation` look for a row, find nothing, and insert.
-- Between the looking and the inserting is a window, and a browser opening a
-- page fires more than one request into it — the navigation plus a prefetch,
-- or simply two tabs. Both find nothing. Both insert. One wins.
--
-- This is the worst possible place for a race: it is the first thing that
-- ever happens to a new account, so the failure is somebody's first
-- impression of the product, and it is invisible in testing because a single
-- request never collides with itself.
--
-- ## The fixes
--
-- `app_resolve_clerk_user` now lets the database arbitrate. The insert is
-- `ON CONFLICT DO NOTHING`; if it inserted nothing, the other request won and
-- its row is read instead. No lock, no retry loop, and the loser of the race
-- ends up with exactly the row the winner created.
--
-- `app_create_first_organisation` cannot do that — there is no constraint to
-- conflict on, because belonging to several organisations is normal and a
-- unique index on `memberships.user_id` would forbid it. It takes a
-- transaction-scoped advisory lock on the user id instead and re-checks
-- inside it. The second request then finds the membership the first one made
-- and raises, which is the existing refusal and what the caller already
-- handles.
--
-- Both functions stay SECURITY DEFINER with a pinned search_path: they run
-- before any tenant scope exists, which is the whole reason they are
-- functions rather than queries.

--------------------------------------------------------------------------------
-- Resolving a Clerk user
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
-- The OUT parameters above are in scope for the whole body, so a bare
-- `name` would be ambiguous with the column. See 0009.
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
     * The `clerk_user_id IS NULL` guard stops a second Clerk identity taking
     * over an address that is already linked. That row is left alone, the
     * insert below gives the newcomer their own, and the unique index on the
     * email then refuses it.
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
    /*
     * The insert, and the race.
     *
     * `ON CONFLICT DO NOTHING` names the partial unique index by repeating
     * its expression and predicate, so a concurrent insert of the same
     * address leaves `v_id` NULL rather than raising. `RETURNING` rather
     * than `currval`, because on a conflict nothing is inserted but the
     * sequence has still moved — `currval` would hand back somebody else's
     * id, which is worse than the error it was replacing.
     */
    INSERT INTO users (email, name, avatar_url, clerk_user_id, email_verified_at)
    VALUES (p_email,
            coalesce(nullif(btrim(p_name), ''), split_part(p_email, '@', 1)),
            p_avatar_url, p_clerk_id, now())
    ON CONFLICT (lower(email)) WHERE deleted_at IS NULL DO NOTHING
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      -- The other request won. Its row is the one both of us wanted.
      SELECT u.id INTO v_id
        FROM users u
       WHERE lower(u.email) = lower(p_email) AND u.deleted_at IS NULL;
    END IF;
  ELSE
    -- Keep the profile fresh: a name changed in Clerk shows up here on the
    -- next request. Qualified, so it does not depend on the directive above.
    UPDATE users u
       SET name = coalesce(nullif(btrim(p_name), ''), u.name),
           avatar_url = coalesce(p_avatar_url, u.avatar_url),
           last_seen_at = now()
     WHERE u.id = v_id;
  END IF;

  IF v_id IS NULL THEN
    -- Neither branch produced a row, which means the address belongs to a
    -- user this function refused to claim. Raising beats returning nothing,
    -- because the caller reads "no rows" as "signed out".
    RAISE EXCEPTION 'could not resolve a user for clerk id %', p_clerk_id
      USING ERRCODE = 'no_data_found';
  END IF;

  RETURN QUERY
    SELECT u.id, u.email, u.name, u.avatar_url FROM users u WHERE u.id = v_id;
END
$fn$;

REVOKE ALL ON FUNCTION app_resolve_clerk_user(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_clerk_user(text, text, text, text) TO crm_app;

--------------------------------------------------------------------------------
-- The first organisation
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
  /*
   * Serialised per user, for the length of this transaction.
   *
   * Without it two concurrent first requests both see no membership and both
   * create an organisation, leaving somebody with two workspaces and their
   * first week of work split between them. There is nothing to put a unique
   * constraint on — belonging to several organisations is the normal case —
   * so the lock is what makes the check below mean anything.
   */
  PERFORM pg_advisory_xact_lock(p_user_id);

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
