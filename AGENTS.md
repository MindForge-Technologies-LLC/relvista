# Relvista — conventions

A multi-tenant sales CRM. Next.js 16, React 19, Tailwind 4, PostgreSQL.

## The rules that are not negotiable

1. **Every tenant table has `org_id`, `ENABLE` *and* `FORCE` row-level
   security, and at least one policy.** `tests/db/isolation.test.ts`
   discovers tables from the catalog, so one added without a policy fails the
   suite rather than leaking quietly.

2. **The application connects as `crm_runtime`.** It owns nothing, is not a
   superuser and has no `BYPASSRLS`. If it ever gains any of those, every
   isolation test starts passing for the wrong reason.

   **Create and alter this role with SQL only. Never touch it in the Neon
   console.** Neon grants `neon_superuser` to any role it manages, and that
   carries `BYPASSRLS`, `pg_read_all_data` and `pg_write_all_data`. On
   8 November the previous role, `crm_app`, was opened there to copy its
   connection string: Neon replaced it, and it came back bypassing every
   policy with DELETE on every table — including `activities`, whose
   append-only guarantee is exactly the absence of that grant. It could not
   be repaired either, because `ALTER ROLE … NOBYPASSRLS` needs a superuser
   and `REVOKE neon_superuser` needs ADMIN OPTION, and on Neon only
   `cloud_admin` has either. `crm_runtime` replaced it; `crm_app` should be
   deleted from the Neon console and never recreated.

   `crm_app` was deleted on 13 November. SQL could not do it — Neon refuses
   `DROP ROLE` without ADMIN option, which only `cloud_admin` holds — so it went
   through the management API. **`crm_runtime` is itself listed as a
   Neon-managed role.** Opening it in the console to copy a connection string is
   the same action that destroyed `crm_app`. Read its connection string from the
   deployment secret store instead.

   `npm run db:verify` checks all of this against any `DATABASE_URL`, and
   `withOrg` checks it again on every scoped transaction. Run the first
   after anything touches the role.

3. **An unscoped read returns nothing, not everything.** `org_id = NULL` is
   NULL, so a query with no scope succeeds and matches no rows — which looks
   like an empty account rather than a bug. Anything that must legitimately
   run without a tenant gets a function written for it on purpose.

4. **Money is an integer in minor units.** Never a float. A pipeline summed
   as a float disagrees with itself.

5. **Migrations are immutable once applied.** `scripts/migrate.sh` records a
   sha256 and refuses to run when a shipped file has changed. Write a new one.

   The ledger and the schema can drift apart, because DDL applied by any other
   path leaves `schema_migrations` untouched — that happened to production for
   0033–0051, and again for 0052, and is in `STATUS.md`. Never repair it by
   replaying migrations against a schema that already has the tables, and
   never by inserting rows because the tables look present. Prove it first:
   fingerprint the catalog — columns, constraints excluding `contype='n'`,
   indexes, policies, runtime grants, forced-RLS flags, trigger definitions
   and function bodies — on the target and on a database built by applying
   every migration up to the one in question, and only insert the missing rows
   when the two match exactly. Two functions in production are known to differ
   from a clean build in comments alone; `STATUS.md` names them, so a third
   difference is news.

   The running build checks the ledger against the digest it was built with,
   on the lookup that starts every signed-in request. Its own migrations must
   be the first rows of the ledger, unchanged; later rows are tolerated and
   reported as `schema: "ahead"` (`lib/release-health.ts`). That is what lets
   production be migrated before it is released without going down — and it
   holds only for a migration that adds. One that drops or renames something
   the live code reads is not caught by any check here, so it goes through
   expand → migrate → switch → contract, `docs/RUNBOOK.md` §3. Builds made
   before 14 November 2026 compared exactly and stopped on any extra row.

6. **No DELETE grants on tenant data.** Rows are soft-deleted so history stays
   answerable. No tenant table grants DELETE to `crm_runtime`; `npm run
   db:verify` checks it.

   Fifteen tables go further and withhold UPDATE as well, so they are
   append-only. Thirteen of them the application may insert into:
   `activities`, `billing_events`, `company_scores`, `forecast_targets`,
   `notifications`, `notification_reads`, `task_reminders`,
   `deal_renewal_reminders`, `api_mutation_receipts`, `delivery_attempts`,
   `delivery_receipts`, `sequence_reply_receipts` and `email_log_receipts`.

   The remaining two withhold INSERT too. `audit_events` and `deal_changes`
   are written only by triggers, so the application can read its own history
   and cannot author it. That is the point: a log the app can write is a log
   the app can forge.

   To re-derive this list rather than trust it, ask the catalog: the
   append-only tables are those where `crm_runtime` holds SELECT and no UPDATE,
   and the trigger-written two are the subset with no INSERT either.

7. **Derived numbers are derived.** Open-deal counts, pipeline value and win
   probability are computed from `deals`. Storing them creates a second
   version of the truth that drifts the first time a deal moves.

## Commands

```bash
npm run db:start     # local Postgres on 5434, creates roles and databases
npm run db:migrate   # apply pending migrations
npm run db:status    # applied / pending / CHANGED
npm run db:reset     # drop and recreate both databases
npm run db:verify    # the tenancy rules above, against any DATABASE_URL
npm test             # the database suite, against salescrm_test
npm run lint         # eslint, which also rejects raw form controls
npm run dev          # the app
```

Before a deploy, against the database that deploy will talk to:

```bash
npm run release:check   # tenancy, plus every migration checksum
npm run build           # the Worker, and an attestation of what it expects
```

`release:check` fails on a pending migration, a changed one, and on a
database ahead of the checkout. It exists because the opposite happened three
times in two days: code reached production before its migration and every
route that touched the new table returned 500. The incidents are in
`STATUS.md`. `npm run deploy` runs the gate; a push that triggers a deploy
from the Cloudflare dashboard does not, which is why branch protection is
still on the list.

## Comments

Write them. Explain *why* a thing is the way it is, especially where the
obvious approach was tried and did not work — migrations `0003` and `0004`
are the model. The previous author's `.builderrules` banned comments; that
file is gone.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
