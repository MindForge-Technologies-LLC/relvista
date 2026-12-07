import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { listCompanies } from "@/lib/db/companies";

/**
 * Tenant isolation.
 *
 * This is the most important file in the repository. Everything else is a
 * feature; this is the promise that one customer cannot read another's
 * pipeline, and it is the only promise whose failure is unrecoverable — you
 * cannot apologise a disclosure back.
 *
 * It runs as `crm_app`, which owns nothing and holds no BYPASSRLS, because
 * row-level security does not apply to a table's owner unless the table is
 * FORCEd and does not apply to a superuser at all. A test of these policies
 * run as the wrong role passes whatever the policies happen to say.
 *
 * ## The failure mode being guarded
 *
 * An unscoped read returns *nothing*, not everything — `org_id = NULL` is
 * NULL rather than false. That sounds safe and is the trap: it looks like an
 * empty account rather than a missing scope, so the bug ships and is noticed
 * weeks later by a customer who thinks their data is gone. Several tests
 * below assert the empty result deliberately, so that a future policy change
 * which opens it up fails here rather than in production.
 */

let acme: number;
let rival: number;

beforeEach(async () => {
  await truncateAll();

  // Signup runs as the app role with no scope, which is the only way it ever
  // runs in production. If this stops working, nobody can create an account.
  const [a] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  acme = Number(a!.org_id);
  rival = Number(r!.org_id);

  await migrator`
    INSERT INTO companies (org_id, name) VALUES
      (${acme}, 'Acme Customer'), (${rival}, 'Rival Customer')`;
});

afterAll(closeAll);

describe("reading across tenants", () => {
  it("shows a tenant only its own rows", async () => {
    const mine = await asOrg(acme, (tx) => tx`SELECT name FROM companies`);
    expect(mine.map((r) => r.name)).toEqual(["Acme Customer"]);

    const theirs = await asOrg(rival, (tx) => tx`SELECT name FROM companies`);
    expect(theirs.map((r) => r.name)).toEqual(["Rival Customer"]);
  });

  it("returns nothing at all when no scope is set", async () => {
    /*
     * The quiet failure. `org_id = NULL` is NULL, so the policy matches no
     * rows and the query succeeds — an unscoped read looks exactly like an
     * empty account. Asserted so that a policy change which turns this into
     * "everything" is caught here.
     */
    const rows = await asOrg(null, (tx) => tx`SELECT name FROM companies`);
    expect(rows).toHaveLength(0);
  });

  it("cannot reach another tenant's row by its id", async () => {
    const [target] = await migrator<{ id: string }[]>`
      SELECT id FROM companies WHERE org_id = ${rival}`;

    const rows = await asOrg(
      acme,
      (tx) => tx`SELECT name FROM companies WHERE id = ${target!.id}`,
    );
    expect(rows).toHaveLength(0);
  });

  it("scopes users to people you share an organisation with", async () => {
    const mine = await asOrg(acme, (tx) => tx`SELECT email FROM users`);
    expect(mine.map((r) => r.email)).toEqual(["rep@acme.test"]);
  });

  it("scopes every tenant table, not just the ones with tests", async () => {
    /*
     * Discovered from the catalog rather than listed, so a table added
     * without a policy fails here instead of leaking quietly. A list would
     * only ever cover what somebody remembered to add to it.
     */
    const tables = await migrator<{ relname: string }[]>`
      SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         -- users is excluded because it is scoped through memberships
         -- rather than an org_id column, and is asserted separately above.
         -- Backticks are deliberately absent: one inside a template literal
         -- terminates it, which costs a confusing parse error.
         AND c.relname NOT IN ('schema_migrations', 'users')
       ORDER BY c.relname`;

    expect(tables.length).toBeGreaterThan(5);

    for (const { relname } of tables) {
      const [row] = await migrator<{ enabled: boolean; forced: boolean; policies: number }[]>`
        SELECT c.relrowsecurity AS enabled,
               c.relforcerowsecurity AS forced,
               (SELECT count(*)::int FROM pg_policies p
                 WHERE p.tablename = c.relname) AS policies
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = ${relname}`;

      // FORCE as well as ENABLE: without it the owner is exempt, and the
      // owner is the role that runs the seeds and the migrations.
      expect(row, `${relname}: row-level security`).toMatchObject({
        enabled: true,
        forced: true,
      });
      expect(row!.policies, `${relname}: has at least one policy`).toBeGreaterThan(0);
    }
  });
});

describe("writing across tenants", () => {
  it("refuses a write stamped with another tenant's id", async () => {
    await expect(
      asOrg(
        rival,
        (tx) => tx`INSERT INTO companies (org_id, name) VALUES (${acme}, 'Stolen')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("refuses an update that would move a row to another tenant", async () => {
    await expect(
      asOrg(acme, (tx) => tx`UPDATE companies SET org_id = ${rival}`),
    ).rejects.toThrow(/row-level security/i);
  });

  it("cannot grant itself a membership in another organisation", async () => {
    /*
     * The actual escalation this scheme exists to stop. `memberships` keeps
     * its scope check on INSERT for exactly this reason, while
     * `organisations` and `users` do not — see migration 0003.
     */
    const [victim] = await migrator<{ id: string }[]>`
      SELECT u.id FROM users u
        JOIN memberships m ON m.user_id = u.id
       WHERE m.org_id = ${acme}`;

    await expect(
      asOrg(
        rival,
        (tx) => tx`
          INSERT INTO memberships (org_id, user_id, role)
          VALUES (${acme}, ${victim!.id}, 'owner')`,
      ),
    ).rejects.toThrow(/row-level security/i);
  });
});

describe("privileges the application deliberately does not have", () => {
  it("cannot delete a company", async () => {
    // Rows are soft-deleted so "what did the pipeline look like in March"
    // stays answerable. The grant is what enforces it, not a convention.
    await expect(
      asOrg(acme, (tx) => tx`DELETE FROM companies`),
    ).rejects.toThrow(/permission denied/i);
  });

  it("cannot update an activity", async () => {
    // Append-only by withheld privilege. An activity log you can edit is a
    // log nobody can rely on in a deal review.
    await expect(
      asOrg(acme, (tx) => tx`UPDATE activities SET subject = 'rewritten'`),
    ).rejects.toThrow(/permission denied/i);
  });

  it("cannot read a table it was never granted", async () => {
    await expect(
      asOrg(acme, (tx) => tx`SELECT * FROM schema_migrations`),
    ).rejects.toThrow(/permission denied/i);
  });
});

describe("signup", () => {
  it("creates an organisation, a user and an owner membership together", async () => {
    const [row] = await app<{ org_id: string; user_id: string }[]>`
      SELECT * FROM app_signup('Third', 'third', 'rep@third.test', 'Third Rep')`;

    const orgId = Number(row!.org_id);
    const members = await asOrg(
      orgId,
      (tx) => tx`SELECT role FROM memberships WHERE user_id = ${row!.user_id}`,
    );
    expect(members.map((m) => m.role)).toEqual(["owner"]);
  });

  it("refuses a duplicate email, whatever its case", async () => {
    await expect(
      app`SELECT * FROM app_signup('Copy', 'copy', 'REP@acme.test', 'Copy')`,
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it("refuses a slug that is not URL-shaped", async () => {
    await expect(
      app`SELECT * FROM app_signup('Bad', 'Not A Slug!', 'x@bad.test', 'X')`,
    ).rejects.toThrow(/check constraint|slug_shape/i);
  });

  it("seeds the pipeline the way sign-up actually calls it", async () => {
    /*
     * Separate statements, not one transaction.
     *
     * This is the shape of the real sign-up path and the reason it broke:
     * `app_signup` sets the scope inside its own transaction, that setting is
     * transaction-local, and the pipeline seed arrived as a later statement
     * with no scope at all. Sign-up failed with "new row violates row-level
     * security policy for table pipelines".
     *
     * The original test called the function inside `asOrg`, which supplied a
     * scope the application did not have. It passed, and the bug shipped.
     */
    const [row] = await app<{ org_id: string }[]>`
      SELECT org_id FROM app_signup('Fourth', 'fourth', 'rep@fourth.test', 'Fourth')`;
    const orgId = Number(row!.org_id);

    // Exactly what `seedDefaultPipeline` does: its own transaction, scope set.
    await asOrg(orgId, (tx) => tx`SELECT app_seed_default_pipeline(${orgId})`);

    const seeded = await asOrg(
      orgId,
      (tx) => tx`SELECT count(*)::int AS n FROM pipeline_stages`,
    );
    expect(seeded[0]!.n).toBe(7);
  });

  it("refuses to seed a pipeline with no scope", async () => {
    // The failing call, asserted directly, so nobody moves it back onto the
    // unscoped object because it "runs during sign-up like the others".
    await expect(
      asOrg(null, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`),
    ).rejects.toThrow(/row-level security/i);
  });

  it("gives a new organisation a working pipeline", async () => {
    // An empty board is a setup task disguised as a product.
    await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);

    const stages = await asOrg(
      acme,
      (tx) => tx`SELECT name, outcome FROM pipeline_stages ORDER BY position`,
    );
    expect(stages).toHaveLength(7);
    expect(stages[0]!.name).toBe("Discovery");
    expect(stages.filter((s) => s.outcome === "won")).toHaveLength(1);
    expect(stages.filter((s) => s.outcome === "lost")).toHaveLength(1);
  });
});

describe("an organisation keeps an owner", () => {
  it("refuses to demote the last one", async () => {
    /*
     * Spans rows, so it is a trigger rather than a constraint: no single row
     * is invalid, but the last owner leaving makes the organisation
     * unadministrable and recovering from that is a support ticket.
     */
    await expect(
      asOrg(acme, (tx) => tx`UPDATE memberships SET role = 'member'`),
    ).rejects.toThrow(/at least one owner/i);
  });

  it("allows it once there is a second owner", async () => {
    await migrator`
      INSERT INTO users (email, name) VALUES ('second@acme.test', 'Second')`;
    await migrator`
      INSERT INTO memberships (org_id, user_id, role)
      SELECT ${acme}, id, 'owner' FROM users WHERE email = 'second@acme.test'`;

    await asOrg(
      acme,
      (tx) => tx`UPDATE memberships SET role = 'member'
                  WHERE user_id = (SELECT id FROM users WHERE email = 'rep@acme.test')`,
    );

    const owners = await asOrg(
      acme,
      (tx) => tx`SELECT count(*)::int AS n FROM memberships WHERE role = 'owner'`,
    );
    expect(owners[0]!.n).toBe(1);
  });
});

describe("Clerk identity resolution", () => {
  /*
   * Clerk owns who somebody is; this database owns what they may see. These
   * cover the seam, and the email-claim path in particular — it is the one
   * step that could hand somebody another person's organisation if it were
   * ever fed an unverified address.
   */
  const CLERK_A = "user_2abcdefghijklmnop";
  const CLERK_B = "user_2zyxwvutsrqponml";

  it("creates a local user the first time a Clerk id is seen", async () => {
    const [row] = await app<{ user_id: string; email: string; name: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'new@acme.test', 'New Person', NULL)`;

    expect(row!.email).toBe("new@acme.test");
    expect(row!.name).toBe("New Person");
  });

  it("returns the same local user on every later request", async () => {
    const [first] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'new@acme.test', 'New Person', NULL)`;
    const [again] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'new@acme.test', 'New Person', NULL)`;

    expect(again!.user_id).toBe(first!.user_id);
  });

  it("claims an existing user by email, keeping their organisation", async () => {
    /*
     * The migration path. Somebody who existed before Clerk signs in through
     * it and must land in their own pipeline, not a stranger's empty one.
     */
    const [row] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_B}, 'rep@acme.test', 'Acme Rep', NULL)`;

    const existing = await migrator<{ id: string; clerk_user_id: string }[]>`
      SELECT id, clerk_user_id FROM users WHERE lower(email) = 'rep@acme.test'`;

    expect(existing[0]!.id).toBe(row!.user_id);
    expect(existing[0]!.clerk_user_id).toBe(CLERK_B);

    // And the membership they already had is intact.
    const orgs = await app<{ org_id: string }[]>`
      SELECT org_id FROM app_user_organisations(${row!.user_id}::bigint)`;
    expect(orgs.map((o) => Number(o.org_id))).toContain(acme);
  });

  it("does not claim a user who is already linked to a different Clerk id", async () => {
    await app`SELECT * FROM app_resolve_clerk_user(${CLERK_B}, 'rep@acme.test', 'Acme Rep', NULL)`;

    /*
     * A second Clerk identity presenting the same address must not take it
     * over — that is somebody else's organisation and their pipeline.
     *
     * The refusal used to come from the unique index as a generic duplicate
     * key error. Since 0011 the function raises its own message under the
     * same SQLSTATE, because the insert is now `ON CONFLICT DO NOTHING` and
     * has to decide for itself whether the row it collided with is its own
     * concurrent twin or a stranger. The guarantee is identical; only the
     * wording moved, so this matches either.
     */
    await expect(
      app`SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'rep@acme.test', 'Impostor', NULL)`,
    ).rejects.toThrow(/already linked|duplicate key|unique/i);

    // The part that actually matters, which this test only used to claim in
    // a comment: the original link still points where it did.
    const after = await migrator<{ clerk_user_id: string; name: string }[]>`
      SELECT clerk_user_id, name FROM users WHERE lower(email) = 'rep@acme.test'`;
    expect(after).toHaveLength(1);
    expect(after[0]!.clerk_user_id).toBe(CLERK_B);
    expect(after[0]!.name).toBe("Acme Rep");
  });

  it("refuses to give somebody a second first organisation", async () => {
    // Guards a double-submit leaving a user with two organisations and half
    // their data in each.
    const [row] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'solo@acme.test', 'Solo', NULL)`;
    const userId = Number(row!.user_id);

    await app`SELECT app_create_first_organisation(${userId}, 'Solo Co', 'solo-co')`;

    await expect(
      app`SELECT app_create_first_organisation(${userId}, 'Solo Again', 'solo-again')`,
    ).rejects.toThrow(/already belongs/i);
  });

  it("gives that first organisation a working pipeline", async () => {
    const [row] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'fresh@acme.test', 'Fresh', NULL)`;
    const [org] = await app<{ app_create_first_organisation: string }[]>`
      SELECT app_create_first_organisation(${Number(row!.user_id)}, 'Fresh Co', 'fresh-co')`;

    const orgId = Number(org!.app_create_first_organisation);
    const stages = await asOrg(orgId, (tx) => tx`SELECT count(*)::int AS n FROM pipeline_stages`);
    expect(stages[0]!.n).toBe(7);
  });

  it("lets a second person with the same first name sign up", async () => {
    /*
     * This happened in production. The layout asks for "<first name>'s
     * workspace", so the second Mohamed to arrive was handed a slug the
     * first Mohamed already had, the insert raised unique_violation, and the
     * request 500ed — on every reload, forever, because the layout retries
     * whenever a signed-in user belongs to nothing. The account existed and
     * could never get a workspace.
     */
    const [first] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_A}, 'one@acme.test', 'Mohamed One', NULL)`;
    const [second] = await app<{ user_id: string }[]>`
      SELECT * FROM app_resolve_clerk_user(${CLERK_B}, 'two@acme.test', 'Mohamed Two', NULL)`;

    const [a] = await app<{ app_create_first_organisation: string }[]>`
      SELECT app_create_first_organisation(
        ${Number(first!.user_id)}, 'Alex''s workspace', 'alex-s-workspace')`;
    const [b] = await app<{ app_create_first_organisation: string }[]>`
      SELECT app_create_first_organisation(
        ${Number(second!.user_id)}, 'Alex''s workspace', 'alex-s-workspace')`;

    const orgA = Number(a!.app_create_first_organisation);
    const orgB = Number(b!.app_create_first_organisation);
    expect(orgB).not.toBe(orgA);

    const slugs = await migrator<{ slug: string }[]>`
      SELECT slug FROM organisations WHERE id IN (${orgA}, ${orgB}) ORDER BY id`;
    expect(slugs.map((s) => s.slug)).toEqual([
      "alex-s-workspace",
      // Suffixed, not rejected. The name is left alone: two people may both
      // call their workspace that, and only the slug has to be unique.
      "alex-s-workspace-2",
    ]);

    // And the second one is a working workspace, not a bare row.
    const stages = await asOrg(orgB, (tx) => tx`SELECT count(*)::int AS n FROM pipeline_stages`);
    expect(stages[0]!.n).toBe(7);
  });

  it("keeps suffixing past the second collision", async () => {
    const ids: number[] = [];
    for (const [clerk, email] of [
      [CLERK_A, "a@dup.test"],
      [CLERK_B, "b@dup.test"],
      ["user_2mnopqrstuvwxyz", "c@dup.test"],
    ] as const) {
      const [row] = await app<{ user_id: string }[]>`
        SELECT * FROM app_resolve_clerk_user(${clerk}, ${email}, 'Same Name', NULL)`;
      const [org] = await app<{ app_create_first_organisation: string }[]>`
        SELECT app_create_first_organisation(
          ${Number(row!.user_id)}, 'Same workspace', 'same-workspace')`;
      ids.push(Number(org!.app_create_first_organisation));
    }

    const slugs = await migrator<{ slug: string }[]>`
      SELECT slug FROM organisations WHERE id = ANY(${ids}) ORDER BY id`;
    expect(slugs.map((s) => s.slug)).toEqual([
      "same-workspace",
      "same-workspace-2",
      "same-workspace-3",
    ]);
  });

  it("keeps the suffixed slug within the shape the column allows", async () => {
    // 48 characters, which is what lib/auth/context.ts truncates to — so a
    // naive suffix would push it past the 50 the CHECK permits.
    const long = "a".repeat(48);

    const ids: number[] = [];
    for (const [clerk, email] of [
      [CLERK_A, "long-a@dup.test"],
      [CLERK_B, "long-b@dup.test"],
    ] as const) {
      const [row] = await app<{ user_id: string }[]>`
        SELECT * FROM app_resolve_clerk_user(${clerk}, ${email}, 'Long', NULL)`;
      const [org] = await app<{ app_create_first_organisation: string }[]>`
        SELECT app_create_first_organisation(${Number(row!.user_id)}, 'Long', ${long})`;
      ids.push(Number(org!.app_create_first_organisation));
    }

    const slugs = await migrator<{ slug: string }[]>`
      SELECT slug FROM organisations WHERE id = ANY(${ids}) ORDER BY id`;
    expect(slugs[1]!.slug).toBe(`${"a".repeat(44)}-2`);
    // The constraint the second insert would otherwise have traded one
    // failure for another on.
    expect(slugs[1]!.slug.length).toBeLessThanOrEqual(50);
  });
});

/**
 * The role the application connects as.
 *
 * Every test above this point proves the policies are right. None of them
 * could notice the way this actually broke in production: `DATABASE_URL`
 * pointed at Neon's `neondb_owner`, which holds `rolbypassrls`, and
 * Postgres skips every policy for such a role. `FORCE` does not help — that
 * only closes the separate hole of a table owner reading its own table.
 *
 * The result was a database whose catalogue said row-level security was
 * enabled and forced on all sixteen tenant tables, with a policy on each,
 * serving both organisations' companies to a brand-new account. The suite
 * passed throughout, because it connects as `crm_app`.
 *
 * So the client now proves, on every scoped transaction, that policies
 * apply to it at all — and these two cases are what that proof is worth.
 */
describe("the connecting role", () => {
  it("is one that row-level security applies to", async () => {
    const [row] = await app<{ unsafe: boolean }[]>`
      SELECT (rolsuper OR rolbypassrls) AS unsafe
        FROM pg_roles WHERE rolname = current_user`;
    expect(row!.unsafe).toBe(false);
  });

  it("refuses to serve tenant data when it can bypass the policies", async () => {
    /*
     * `crm_migrator` owns the tables and holds BYPASSRLS, which is exactly
     * the shape of the role production was deployed with. Pointed at it,
     * the client has to refuse rather than return every tenant's rows.
     */
    const database = process.env.PGDATABASE ?? "salescrm_test";
    const original = process.env.DATABASE_URL;

    await endPool();
    process.env.DATABASE_URL = `postgres://crm_migrator:dev@127.0.0.1:5434/${database}`;

    try {
      await expect(listCompanies(acme)).rejects.toThrow(
        /bypass row-level security/,
      );
    } finally {
      await endPool();
      if (original === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = original;
    }
  });

  it("serves it again as soon as the connection is a safe one", async () => {
    // The verdict is not cached across a change of connection string, so a
    // corrected DATABASE_URL recovers without a redeploy. What the list
    // contains is other tests' business; that it answers at all is this one's.
    await expect(listCompanies(acme)).resolves.toHaveProperty("rows");
  });
});
