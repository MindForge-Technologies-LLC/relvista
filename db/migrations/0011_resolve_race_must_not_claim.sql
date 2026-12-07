-- Close the takeover that 0010 opened.
--
-- ## What 0010 got wrong
--
-- 0010 fixed a genuine race — two concurrent first requests both inserting
-- the same user — by making the insert `ON CONFLICT DO NOTHING` and reading
-- back the row that won. That read was:
--
--     SELECT u.id INTO v_id FROM users u
--      WHERE lower(u.email) = lower(p_email) AND u.deleted_at IS NULL;
--
-- which answers "who has this address", not "did my own duplicate request
-- get there first". Those are the same row only in the case being fixed.
--
-- In every other case the conflict means the address is already claimed by a
-- *different* Clerk identity — and before 0010 that raised a duplicate-key
-- error, which is what kept a second Clerk account from inheriting somebody
-- else's organisation. 0010 swallowed the error and returned them the
-- claimed row. Signing up with a known colleague's email would have handed
-- over their pipeline.
--
-- `tests/db/isolation.test.ts` caught it on the first run:
--
--     does not claim a user who is already linked to a different Clerk id
--     AssertionError: promise resolved ... instead of rejecting
--
-- ## The fix
--
-- The fallback read matches on the Clerk id as well. The only row this
-- function may adopt after losing a race is one carrying its own identity —
-- that is, the one its own concurrent twin just created. Anything else is
-- somebody else's account, and it raises exactly as it did before 0010.
--
-- The race fix survives, because the twin writes the same `clerk_user_id`.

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
     * over an address that is already linked.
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
     * `ON CONFLICT DO NOTHING` names the partial unique index by repeating
     * its expression and predicate, so a concurrent insert of the same
     * address leaves `v_id` NULL rather than raising. `RETURNING` rather
     * than `currval`: on a conflict nothing is inserted but the sequence has
     * still moved, so `currval` would return somebody else's id.
     */
    INSERT INTO users (email, name, avatar_url, clerk_user_id, email_verified_at)
    VALUES (p_email,
            coalesce(nullif(btrim(p_name), ''), split_part(p_email, '@', 1)),
            p_avatar_url, p_clerk_id, now())
    ON CONFLICT (lower(email)) WHERE deleted_at IS NULL DO NOTHING
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
      /*
       * Something else holds this address. The *only* acceptable something
       * else is this request's own duplicate, which wrote the same Clerk id
       * — so that is what is matched on. A row belonging to another identity
       * does not match, `v_id` stays NULL, and the raise below refuses the
       * sign-in rather than handing over the account.
       *
       * Matching on the address alone is how 0010 turned a race fix into a
       * takeover. See the header.
       */
      SELECT u.id INTO v_id
        FROM users u
       WHERE lower(u.email) = lower(p_email)
         AND u.clerk_user_id = p_clerk_id
         AND u.deleted_at IS NULL;

      IF v_id IS NULL THEN
        RAISE EXCEPTION
          'email % is already linked to a different identity', p_email
          USING ERRCODE = 'unique_violation';
      END IF;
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

  RETURN QUERY
    SELECT u.id, u.email, u.name, u.avatar_url FROM users u WHERE u.id = v_id;
END
$fn$;

REVOKE ALL ON FUNCTION app_resolve_clerk_user(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_resolve_clerk_user(text, text, text, text) TO crm_app;
