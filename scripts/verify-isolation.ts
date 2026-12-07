/**
 * Does this database actually isolate its tenants?
 *
 *   DATABASE_URL=postgres://... npx tsx scripts/verify-isolation.ts
 *
 * Run it against every environment before trusting it with customer data,
 * and against production after any change to the connection string.
 *
 * ## Why this exists
 *
 * `tests/db/isolation.test.ts` proves the policies are right. It cannot
 * prove the deployed application connects as a role those policies apply
 * to — it connects as `crm_app` by construction, which is the whole point
 * of the suite and also its blind spot.
 *
 * Production was deployed with `DATABASE_URL` pointing at Neon's
 * `neondb_owner`, which holds `rolbypassrls`. Postgres skips every policy
 * for such a role, so an unscoped read returned both tenants' rows while
 * the catalogue reported row-level security enabled and forced on all
 * sixteen tables and the suite stayed green. Nothing in the repository
 * looked at the one fact that mattered: who the application logs in as.
 *
 * This checks the three rules in AGENTS.md that together make tenancy hold,
 * in the order they fail:
 *
 *   2. the role cannot bypass row-level security
 *   1. every tenant table has it enabled, forced, and a policy
 *   3. a read with no scope returns nothing, not everything
 *
 * Exits non-zero on the first rule that does not hold, so it can gate a
 * deploy.
 */
import { Pool } from "pg";
import { RUNTIME_UNSAFE_SQL } from "../db/runtime-safety";

const url = process.env.DATABASE_URL?.trim().replace(/^(['"])([\s\S]*)\1$/, "$2");
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(2);
}

/*
 * The tables that hold one organisation's data. Discovered from the
 * catalogue rather than listed, so a table added without a policy is caught
 * here instead of leaking quietly — the same reason the test suite
 * discovers them.
 */
const TENANT_TABLES = `
  SELECT c.relname AS name,
         c.relrowsecurity AS enabled,
         c.relforcerowsecurity AS forced,
         (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id'
                       AND a.attisdropped = false
   WHERE n.nspname = 'public' AND c.relkind = 'r'
   ORDER BY c.relname`;

// Wrapped rather than top level: this file is run through tsx, which emits
// CommonJS, and top-level await is not available there.
async function main() {
  const problems: string[] = [];
  const pool = new Pool({ connectionString: url, max: 1 });

  try {
    const role = await pool.query<{ name: string; unsafe: boolean }>(
      `SELECT current_user AS name, ${RUNTIME_UNSAFE_SQL} AS unsafe`,
    );

    const who = role.rows[0];
    if (!who) {
      problems.push("The current role is not in pg_roles, which should be impossible.");
    } else if (who.unsafe !== false) {
      problems.push(
        `Unsafe connection as "${who.name}". Expected crm_runtime with no elevated attributes, ` +
        "role memberships, schema ownership or CREATE privilege; forced tenant policies; " +
        "no DELETE/TRUNCATE on tenant data or UPDATE on append-only history. " +
        "Create and alter the runtime role with SQL only; see AGENTS.md rule 2.",
      );
    } else {
      console.log(`Runtime grants and tenant policies ok — connected as ${who.name}.`);
    }

    const tables = await pool.query<{
      name: string;
      enabled: boolean;
      forced: boolean;
      policies: string;
    }>(TENANT_TABLES);

    if (tables.rows.length === 0) {
      problems.push("Rule 1: found no tables with an org_id column at all.");
    }

    for (const table of tables.rows) {
      const missing: string[] = [];
      if (!table.enabled) missing.push("RLS not enabled");
      if (!table.forced) missing.push("RLS not forced");
      if (Number(table.policies) === 0) missing.push("no policy");
      if (missing.length > 0) {
        problems.push(`Rule 1: ${table.name} — ${missing.join(", ")}.`);
      }
    }

    if (problems.length === 0) {
      console.log(`Rule 1 ok — ${tables.rows.length} tenant tables, all enabled, forced, with a policy.`);
    }

    /*
     * The live proof, and the only one that cannot be satisfied by a
     * misleading catalogue: with no scope set, a tenant table must match no
     * rows. `org_id = NULL` is NULL, so the policy admits nothing.
     */
    const leak = await pool.query<{ visible: string }>(
      "SELECT count(*) AS visible FROM companies",
    );
    const visible = Number(leak.rows[0]!.visible);
    if (visible > 0) {
      problems.push(
        `Rule 3: an unscoped read of companies returned ${visible} rows. It must ` +
          "return none. This is a live cross-tenant disclosure.",
      );
    } else {
      console.log("Rule 3 ok — an unscoped read of companies returns nothing.");
    }
  } finally {
    await pool.end();
  }

  if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s):\n`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }

  console.log("\nTenant isolation holds for this connection.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
});
