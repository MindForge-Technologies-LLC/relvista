-- Moving to a Clerk production instance without locking everybody out.
--
-- ## What happens without this
--
-- A Clerk production instance starts empty. Existing people re-sign-up and
-- Clerk mints them a *new* user id, so for an account already in `users`
-- every branch of `app_resolve_clerk_user` (0011) misses in turn:
--
--   1. lookup by clerk_user_id        — misses, the row holds the old id
--   2. claim by email                 — misses, guarded by
--                                       `clerk_user_id IS NULL` and the row
--                                       holds the old id, not NULL
--   3. INSERT                         — conflicts on lower(email)
--   4. fallback by email + clerk id   — misses, same reason as 1
--
-- and the function raises `email % is already linked to a different
-- identity`. Not a degraded sign-in: every existing account is refused,
-- permanently, with a 500. Verified by reading the function body rather
-- than assuming — an earlier review of this guessed the user would get in
-- with a stale id, and that is not what the code does.
--
-- ## Why a function and not an UPDATE in this file
--
-- Because the unlink has to happen *at* the cutover, not whenever
-- migrations next run. Unlink a week early and everyone who signs in
-- before the switch is relinked to their old development identity by the
-- claim branch, and the cutover locks them out exactly as before. So this
-- migration ships the operation and the runbook names the moment.
--
-- ## Why this is not an account-takeover hole
--
-- It removes the `clerk_user_id IS NULL` guard's subject, not the guard.
-- That guard stops a second Clerk identity seizing an address that is
-- already linked. At cutover there is no valid linkage left to protect —
-- the identity provider those ids belong to is gone. The remaining barrier
-- is the one that always mattered: `lib/auth/context.ts` passes only the
-- primary *verified* address, so claiming a row still requires control of
-- the mailbox.
--
-- Runbook, in order:
--
--   1. put the production Clerk keys on the Worker
--   2. SELECT app_unlink_clerk_identities();
--   3. sign in once yourself and confirm your organisation is there
--
-- Between 1 and 2 existing users get the error above; keep the gap short.

CREATE OR REPLACE FUNCTION app_unlink_clerk_identities()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_unlinked bigint;
BEGIN
  UPDATE users
     SET clerk_user_id = NULL,
         updated_at = now()
   WHERE clerk_user_id IS NOT NULL
     AND deleted_at IS NULL;

  GET DIAGNOSTICS v_unlinked = ROW_COUNT;
  RETURN v_unlinked;
END
$fn$;

/*
 * Not granted to crm_app. This is an operator action taken once, by hand,
 * during a provider migration — the role that serves requests has no
 * business being able to detach every identity in the product.
 */
REVOKE ALL ON FUNCTION app_unlink_clerk_identities() FROM PUBLIC;

COMMENT ON FUNCTION app_unlink_clerk_identities() IS
  'Cutover step for moving Clerk instances: detaches every stored Clerk id so the verified-email claim path in app_resolve_clerk_user can relink accounts. Run once, immediately after switching the keys.';
