-- Invitations, so a workspace can have a second person in it.
--
-- Until now every account was a workspace of one. `memberships` has had four
-- roles since 0001 and every action checks them, but there was no way for a
-- second person to acquire one: signing in through Clerk creates a user, and
-- the app layout hands anyone without an organisation a fresh workspace of
-- their own. Two colleagues signing up got two empty companies, which is the
-- opposite of a CRM.
--
-- ## The token is stored hashed
--
-- An invitation link is a bearer credential: whoever holds it can join. So
-- the row keeps a SHA-256 of it and never the token itself, exactly as a
-- password would be handled. A dump of this table is then a list of who was
-- invited rather than a set of working keys to other people's data. The
-- application hashes with Web Crypto before it ever reaches SQL, which also
-- keeps the plaintext out of query logs.
--
-- ## An invitation cannot mint an owner
--
-- 'owner' is missing from the role check on purpose. Ownership carries
-- billing and deletion, and it is transferred deliberately rather than handed
-- out by a link that may be forwarded. The worst an invitation can do is add
-- an admin.
--
-- ## Accepting is SECURITY DEFINER, like signing up
--
-- The person accepting is, by definition, not yet a member of the
-- organisation they are joining, so they have no scope and the tenant policy
-- would hide the invitation from them. This is the same shape as
-- `app_resolve_clerk_user`: a narrow function that reads one row by a secret
-- it was given, rather than a grant that would let the application read
-- anything unscoped.

CREATE TABLE IF NOT EXISTS invitations (
  id          bigserial   PRIMARY KEY,
  org_id      bigint      NOT NULL REFERENCES organisations(id),
  -- The address this is for. Acceptance checks it, so an invitation is not
  -- transferable to whoever the link reaches.
  email       text        NOT NULL,
  role        text        NOT NULL DEFAULT 'member',
  -- Hex SHA-256 of the token. Never the token.
  token_hash  text        NOT NULL UNIQUE,
  invited_by  bigint      REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- A link that works forever is a credential nobody remembers issuing.
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by bigint      REFERENCES users(id),
  revoked_at  timestamptz
);

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_role_invitable;
ALTER TABLE invitations ADD CONSTRAINT invitations_role_invitable
  CHECK (role IN ('admin', 'member', 'viewer'));

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_email_shape;
ALTER TABLE invitations ADD CONSTRAINT invitations_email_shape
  CHECK (length(email) BETWEEN 3 AND 320 AND position('@' IN email) > 1);

ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_token_hash_shape;
ALTER TABLE invitations ADD CONSTRAINT invitations_token_hash_shape
  CHECK (token_hash ~ '^[0-9a-f]{64}$');

-- The management list: this organisation's, newest first.
CREATE INDEX IF NOT EXISTS invitations_org_recent
  ON invitations (org_id, created_at DESC);

/*
 * One live invitation per address per organisation.
 *
 * Without this, clicking Invite twice leaves two valid links for the same
 * person, and revoking the one on screen leaves the other working — a
 * revocation that silently does not revoke. Accepted and revoked rows are
 * outside the index so the history stays and a second invitation can be
 * issued after the first is spent.
 */
CREATE UNIQUE INDEX IF NOT EXISTS invitations_one_live_per_email
  ON invitations (org_id, lower(email))
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invitations_isolation ON invitations;
CREATE POLICY invitations_isolation ON invitations
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());

/*
 * UPDATE is granted, unlike the append-only tables, because revoking is an
 * edit to a live record rather than a new event. DELETE is not: a spent or
 * withdrawn invitation is the audit trail of who was offered access.
 */
GRANT SELECT, INSERT, UPDATE ON invitations TO crm_app;
GRANT USAGE, SELECT ON invitations_id_seq TO crm_app;

COMMENT ON TABLE invitations IS
  'Offers of access to a workspace. The token is stored as a SHA-256 hash, never in plaintext.';
COMMENT ON COLUMN invitations.role IS
  'admin, member or viewer. Never owner: ownership is transferred deliberately, not by a forwarded link.';

--------------------------------------------------------------------------------
-- Reading one by its secret, without a scope
--------------------------------------------------------------------------------

/*
 * What the join page shows before anybody commits to anything.
 *
 * Returns a status rather than raising, because every outcome here is a
 * sentence for a person: the link is spent, it was withdrawn, it ran out, it
 * was meant for a different address. A generic failure would leave somebody
 * staring at a page with no idea whether to ask for a new link.
 *
 * It deliberately returns the organisation's name and the invited address
 * and nothing else. That is what a legitimate recipient needs, and it is
 * already known to anybody holding the token.
 */
CREATE OR REPLACE FUNCTION app_invitation_preview(p_token_hash text)
RETURNS TABLE (org_id bigint, org_name text, email text, role text, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
#variable_conflict use_column
DECLARE
  v invitations%ROWTYPE;
BEGIN
  SELECT * INTO v FROM invitations i WHERE i.token_hash = p_token_hash;

  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, NULL::text, 'missing'::text;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT v.org_id,
         o.name,
         v.email,
         v.role,
         CASE
           WHEN v.accepted_at IS NOT NULL THEN 'accepted'
           WHEN v.revoked_at  IS NOT NULL THEN 'revoked'
           WHEN v.expires_at  <= now()    THEN 'expired'
           ELSE 'ok'
         END
    FROM organisations o
   WHERE o.id = v.org_id;
END
$fn$;

REVOKE ALL ON FUNCTION app_invitation_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_invitation_preview(text) TO crm_app;

--------------------------------------------------------------------------------
-- Redeeming one
--------------------------------------------------------------------------------

/*
 * Joining the organisation the token names.
 *
 * ## Why the address has to match
 *
 * A link can be forwarded, pasted into a group chat, or sit in a mailbox
 * somebody else now reads. Checking that the signed-in user's verified
 * address is the one that was invited means possession of the link is not,
 * on its own, enough to get into somebody's CRM. Clerk has already verified
 * the address on the user row, which is what makes this check worth
 * anything.
 *
 * ## Why the row is locked
 *
 * Two tabs, or a double-click, otherwise both read a pending invitation and
 * both insert a membership. FOR UPDATE makes the second wait and then see it
 * already accepted.
 *
 * Already being a member is success, not an error: the invitation is spent
 * and the person is where the link was trying to put them.
 */
CREATE OR REPLACE FUNCTION app_accept_invitation(
  p_token_hash text,
  p_user_id    bigint
)
RETURNS TABLE (org_id bigint, slug text, role text, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
#variable_conflict use_column
DECLARE
  v          invitations%ROWTYPE;
  v_email    text;
  v_existing text;
BEGIN
  SELECT * INTO v FROM invitations i
   WHERE i.token_hash = p_token_hash
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, 'missing'::text;
    RETURN;
  END IF;

  IF v.accepted_at IS NOT NULL THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, 'accepted'::text;
    RETURN;
  END IF;

  IF v.revoked_at IS NOT NULL THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, 'revoked'::text;
    RETURN;
  END IF;

  IF v.expires_at <= now() THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, 'expired'::text;
    RETURN;
  END IF;

  SELECT u.email INTO v_email FROM users u
   WHERE u.id = p_user_id AND u.deleted_at IS NULL;

  IF v_email IS NULL THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, 'missing'::text;
    RETURN;
  END IF;

  IF lower(v_email) <> lower(v.email) THEN
    RETURN QUERY SELECT NULL::bigint, NULL::text, NULL::text, 'wrong-email'::text;
    RETURN;
  END IF;

  SELECT m.role INTO v_existing FROM memberships m
   WHERE m.org_id = v.org_id AND m.user_id = p_user_id AND m.deleted_at IS NULL;

  IF v_existing IS NULL THEN
    INSERT INTO memberships (org_id, user_id, role)
    VALUES (v.org_id, p_user_id, v.role);
    v_existing := v.role;
  END IF;

  UPDATE invitations i
     SET accepted_at = now(), accepted_by = p_user_id
   WHERE i.id = v.id;

  RETURN QUERY
  SELECT v.org_id, o.slug, v_existing, 'ok'::text
    FROM organisations o
   WHERE o.id = v.org_id;
END
$fn$;

REVOKE ALL ON FUNCTION app_accept_invitation(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_accept_invitation(text, bigint) TO crm_app;

COMMENT ON FUNCTION app_accept_invitation(text, bigint) IS
  'Redeems an invitation for a user whose verified address matches it. Runs as definer because the joiner has no scope in the organisation yet.';
