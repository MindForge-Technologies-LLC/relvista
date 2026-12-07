-- A second person called Mohamed can also sign up.
--
-- `app_create_first_organisation` inserted the slug it was handed and did
-- nothing about the unique index on it. The slug is derived from the
-- person's first name — the layout asks for "<first name>'s workspace" — so
-- the second Mohamed to sign up collided with the first, the function
-- raised, and the request 500ed.
--
-- It did not 500 once. The layout calls this whenever a signed-in user
-- belongs to nothing, so every reload re-ran the same failing insert: the
-- account existed in `users`, had no membership, and could never get one.
-- Signing up was a dead end with no way out of it from inside the product.
--
-- ## Why the retry is an exception handler and not a SELECT first
--
-- Looking for a free slug and then inserting it is two statements with a gap
-- in the middle, and the advisory lock above does not close that gap: it is
-- taken on the *user* id, which serialises one person's concurrent first
-- requests and says nothing about two different people arriving with the
-- same name at the same moment. Catching `unique_violation` from the insert
-- itself is the only version that cannot lose that race, because the index
-- is what decides.
--
-- ## Why the name is left alone
--
-- Two workspaces may both be called "Mohamed's workspace" — they belong to
-- different people who never see each other, and renaming somebody's
-- workspace to "Mohamed's workspace 2" because a stranger got there first
-- would be strange. The slug is the identifier and the only thing that has
-- to be unique.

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
  v_org  bigint;
  v_slug text;
  v_try  int;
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

  /*
   * The first free slug: the one asked for, then -2, -3, and so on.
   *
   * The base is truncated to 44 and stripped of a trailing dash before a
   * suffix is added, so the result still satisfies
   * `organisations_slug_shape` — at most 50 characters, alphanumeric at both
   * ends. Suffixing a slug that already ended in a dash would otherwise
   * produce "acme--2", which is legal, and truncating mid-slug could leave
   * "acme-" with nothing after it, which is not.
   */
  v_slug := p_slug;

  FOR v_try IN 1..100 LOOP
    BEGIN
      INSERT INTO organisations (name, slug) VALUES (p_name, v_slug)
      RETURNING id INTO v_org;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      -- Cleared because the failed INSERT leaves whatever was here before.
      v_org  := NULL;
      v_slug := rtrim(left(p_slug, 44), '-') || '-' || (v_try + 1)::text;
    END;
  END LOOP;

  /*
   * A hundred workspaces named after the same first name is not a naming
   * problem any more, and the user id is unique by construction — this is
   * their first organisation, so nothing of theirs can hold it.
   */
  IF v_org IS NULL THEN
    INSERT INTO organisations (name, slug)
    VALUES (p_name, 'workspace-' || p_user_id::text)
    RETURNING id INTO v_org;
  END IF;

  INSERT INTO memberships (org_id, user_id, role) VALUES (v_org, p_user_id, 'owner');

  PERFORM set_config('app.current_org_id', v_org::text, true);
  PERFORM app_seed_default_pipeline(v_org);

  RETURN v_org;
END
$fn$;

REVOKE ALL ON FUNCTION app_create_first_organisation(bigint, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_create_first_organisation(bigint, text, text) TO crm_app;

COMMENT ON FUNCTION app_create_first_organisation(bigint, text, text) IS
  'Gives a user with no membership their own workspace. Finds a free slug rather than failing on a name somebody else already used.';
