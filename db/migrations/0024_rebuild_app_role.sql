-- A new application role, because Neon replaced the old one.
--
-- ## What happened
--
-- `crm_app` was created by `0001` as a plain role: LOGIN, no BYPASSRLS, no
-- ownership, and an explicit grant for every table it is allowed to touch —
-- which is what rules 1, 2 and 6 in AGENTS.md rest on.
--
-- On 8 November it was managed from the Neon console in order to read its
-- connection string. Neon treats a role it manages as its own: the role was
-- replaced, granted `neon_superuser`, and came back with
--
--   * `rolbypassrls = true`, so every policy is skipped for it, and
--   * `pg_read_all_data` + `pg_write_all_data` by inheritance, so it has
--     SELECT, INSERT, UPDATE *and DELETE* on every table in the database —
--     including DELETE on `activities`, which is the single grant whose
--     absence is what makes the activity log append-only.
--
-- Its own explicit grants were gone: `relacl` no longer mentioned it
-- anywhere. The role had the right name and none of the properties the name
-- is supposed to guarantee.
--
-- ## Why this cannot be repaired in place
--
-- `ALTER ROLE ... NOBYPASSRLS` requires a superuser, and `REVOKE
-- neon_superuser` requires ADMIN OPTION on it. On Neon only `cloud_admin`
-- has either, and it is not available to the account owner — `neondb_owner`
-- is a *member* of `neon_superuser`, not an admin of it. So the contaminated
-- role cannot be cleaned by anybody who can log in.
--
-- It can be replaced. A role created with SQL is not adopted by Neon:
-- verified on this database — a probe role created this way came back
-- `rolbypassrls = false` with no `neon_superuser` membership.
--
-- ## Why a new name instead of repairing `crm_app`
--
-- `crm_app` cannot be dropped either: that needs CREATEROLE *and* ADMIN
-- OPTION on the target, and the role was created by Neon's own
-- `cloud_admin`. Confirmed by trying it, on the local cluster first —
-- "permission denied to drop role".
--
-- So the contaminated role can be neither cleaned nor removed from inside
-- the database. `crm_runtime` replaces it. The old one should be deleted
-- from the Neon console, which *can* drop a role it manages; until then it
-- is a login with full access to every table, so it is not optional.
--
-- ## The same name everywhere, on purpose
--
-- Development, the test suite and production all use this one role. Letting
-- production connect as something the tests never exercise is how a role
-- with BYPASSRLS served every tenant's data for a day while 318 tests
-- stayed green.
--
-- ## The password is deliberately not here
--
-- This file is committed. The role is created able to log in and with no
-- password, which can connect to nothing until somebody sets one:
--
--   ALTER ROLE crm_app PASSWORD '<generated>';
--
-- ## Never do this again
--
-- See AGENTS.md rule 2. This role is created and altered with SQL. Opening
-- it in the Neon console is enough to undo everything below.

-- The role itself is created by whatever provisions the environment —
-- `scripts/dev-db.sh` locally, the CI workflow's service container, and one
-- statement run by hand against Neon. Not here: `crm_migrator` has no
-- CREATEROLE, deliberately, so a migration cannot invent a login. This file
-- only says what that role is allowed to touch.
--
--   CREATE ROLE crm_runtime LOGIN NOSUPERUSER NOCREATEDB
--     NOCREATEROLE NOBYPASSRLS NOREPLICATION;
--   ALTER ROLE crm_runtime PASSWORD '<generated>';

GRANT USAGE ON SCHEMA public TO crm_runtime;

-- Tenancy and identity.
GRANT SELECT, INSERT, UPDATE ON organisations, users, memberships TO crm_runtime;
GRANT USAGE, SELECT ON
  organisations_id_seq, users_id_seq, memberships_id_seq TO crm_runtime;

-- The CRM proper.
GRANT SELECT, INSERT, UPDATE ON
  pipelines, pipeline_stages, companies, contacts, deals TO crm_runtime;
GRANT USAGE, SELECT ON
  pipelines_id_seq, pipeline_stages_id_seq, companies_id_seq,
  contacts_id_seq, deals_id_seq, activities_id_seq TO crm_runtime;

/*
 * Append-only, by omission. `activities`, `company_scores`,
 * `forecast_targets`, `notifications` and `notification_reads` get SELECT
 * and INSERT and nothing else: no UPDATE means a logged call cannot be
 * edited, and no DELETE anywhere means history stays answerable. This is
 * rule 6, and it is expressed by what is absent.
 */
GRANT SELECT, INSERT ON activities TO crm_runtime;
GRANT SELECT, INSERT ON company_scores TO crm_runtime;
GRANT USAGE, SELECT ON company_scores_id_seq TO crm_runtime;
GRANT SELECT, INSERT ON forecast_targets TO crm_runtime;
GRANT USAGE, SELECT ON forecast_targets_id_seq TO crm_runtime;
GRANT SELECT, INSERT ON notifications, notification_reads TO crm_runtime;
GRANT USAGE, SELECT ON notifications_id_seq TO crm_runtime;

GRANT SELECT, INSERT, UPDATE ON invitations TO crm_runtime;
GRANT USAGE, SELECT ON invitations_id_seq TO crm_runtime;
GRANT SELECT, INSERT, UPDATE ON tasks TO crm_runtime;
GRANT USAGE, SELECT ON tasks_id_seq TO crm_runtime;
GRANT SELECT, INSERT, UPDATE ON teams, team_members TO crm_runtime;
GRANT USAGE, SELECT ON teams_id_seq, team_members_id_seq TO crm_runtime;
GRANT SELECT, INSERT, UPDATE ON subscriptions TO crm_runtime;
GRANT USAGE, SELECT ON subscriptions_id_seq TO crm_runtime;

/*
 * `sessions` is deliberately absent. 0006 withdrew it when Clerk took over
 * authentication, and re-granting it here would quietly undo that.
 */

/*
 * Every function the application reaches for, discovered rather than
 * listed, so one added later is not silently left unreachable.
 *
 * `app_unlink_clerk_identities` is excluded on purpose: it detaches every
 * identity in the product and is an operator action taken once during a
 * Clerk cutover, not something the role serving requests should be able to
 * do. See 0021.
 */
DO $grants$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname LIKE 'app\_%'
       AND p.proname <> 'app_unlink_clerk_identities'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO crm_runtime', fn);
  END LOOP;
END
$grants$;

/*
 * No COMMENT ON ROLE here: that needs CREATEROLE too, which the migration
 * role deliberately does not have. What the comment would have said lives
 * in AGENTS.md rule 2, which is where somebody will actually read it.
 */
