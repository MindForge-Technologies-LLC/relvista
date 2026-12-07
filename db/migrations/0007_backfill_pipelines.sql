-- Give a pipeline to every organisation that was created without one.
--
-- ## Why any organisation is missing one
--
-- `app_seed_default_pipeline` was called from the `unscoped` object during
-- sign-up, beside `app_signup`. That looked right — both run while creating an
-- account — and it was not. `app_signup` sets the tenant scope inside its own
-- transaction, and the setting is transaction-local by design, so it is gone
-- by the time a separate statement runs. The seed therefore arrived with no
-- scope and was refused:
--
--     new row violates row-level security policy for table "pipelines"
--
-- Sign-up failed at that point, but only *after* the organisation, the user
-- and the owner membership had already been committed by `app_signup`. So
-- every account created during that window exists and is usable, and has
-- nowhere to put a deal.
--
-- The call now runs inside `withOrg`. This repairs what the broken version
-- left behind.
--
-- ## Idempotent
--
-- Keyed on "has no pipeline", so re-running changes nothing and an
-- organisation that already has one is untouched — including one whose team
-- has renamed the stages, which must not be reset.
--
-- Runs as the migrator, which holds BYPASSRLS, so it can see every tenant.
-- That is what a migration is for and is exactly the privilege the
-- application role does not have.

DO $backfill$
DECLARE
  org        record;
  repaired   integer := 0;
BEGIN
  FOR org IN
    SELECT o.id, o.slug
      FROM organisations o
     WHERE o.deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM pipelines p
          WHERE p.org_id = o.id AND p.deleted_at IS NULL
       )
  LOOP
    /*
     * The scope is set for each organisation in turn, because
     * `app_seed_default_pipeline` runs as the caller and writes rows that
     * carry the ordinary policy. BYPASSRLS would let the insert through
     * regardless, but setting the scope means this takes the same path the
     * application does — so if that path is broken, this fails here rather
     * than papering over it.
     */
    PERFORM set_config('app.current_org_id', org.id::text, true);
    PERFORM app_seed_default_pipeline(org.id);
    repaired := repaired + 1;

    RAISE NOTICE 'seeded default pipeline for %', org.slug;
  END LOOP;

  IF repaired = 0 THEN
    RAISE NOTICE 'every organisation already has a pipeline; nothing to repair';
  ELSE
    RAISE NOTICE 'repaired % organisation(s)', repaired;
  END IF;
END
$backfill$;
