/**
 * Development seed.
 *
 * Turns the prototype's 19 hardcoded companies into real rows, and invents
 * the deals and activities they implied but never had — the fixture carried
 * `openDeals: 6` and `pipelineValue: 530111` as columns, with nothing behind
 * them. Those numbers are now aggregates, so the deals have to exist.
 *
 *   npx tsx scripts/seed.ts
 *
 * Idempotent on the organisation slug: re-running wipes that organisation's
 * rows and rebuilds them, so it can be run repeatedly while developing.
 *
 * Deliberately NOT importable by the application. It connects as the migrator
 * so it can write across the tenancy boundary it is creating.
 */
import { Pool } from "pg";
import { tagged } from "../db/tagged";
import { COMPANIES, CURRENT_USER, OWNERS } from "../data/companies";

const pool = new Pool({
  host: "127.0.0.1",
  port: Number(process.env.PGPORT ?? 5434),
  database: process.env.PGDATABASE ?? "salescrm_dev",
  user: "crm_migrator",
  password: "dev",
});

// The tagged template is an adapter over `pg`, not a second driver: see
// `db/tagged.ts`. Values still reach Postgres as bound parameters.
const sql = tagged(pool);

const ORG_SLUG = "acme";
const PASSWORD_HASH_PLACEHOLDER = null;

async function main() {
  console.log(`seeding ${process.env.PGDATABASE ?? "salescrm_dev"}…`);

  const [existing] = await sql<{ id: string }[]>`
    SELECT id FROM organisations WHERE slug = ${ORG_SLUG}`;

  if (existing) {
    // Children first: every one of these references something above it.
    const org = Number(existing.id);
    await sql`DELETE FROM activities WHERE org_id = ${org}`;
    await sql`DELETE FROM deals WHERE org_id = ${org}`;
    await sql`DELETE FROM contacts WHERE org_id = ${org}`;
    await sql`DELETE FROM companies WHERE org_id = ${org}`;
    await sql`DELETE FROM pipeline_stages WHERE org_id = ${org}`;
    await sql`DELETE FROM pipelines WHERE org_id = ${org}`;
    await sql`DELETE FROM memberships WHERE org_id = ${org}`;
    await sql`DELETE FROM organisations WHERE id = ${org}`;
    console.log("  cleared the previous seed");
  }

  const [org] = await sql<{ id: string }[]>`
    INSERT INTO organisations (name, slug) VALUES ('Acme Sales', ${ORG_SLUG})
    RETURNING id`;
  const orgId = Number(org!.id);

  // Every owner named in the fixtures becomes a real user, plus the current
  // user the header shows. Emails are derived so they are stable across runs.
  const people = [CURRENT_USER, ...OWNERS].filter(
    (p, i, all) => all.findIndex((q) => q.name === p.name) === i,
  );

  const userIds = new Map<string, number>();
  for (const person of people) {
    const email =
      person.email ?? `${person.name.toLowerCase().replace(/[^a-z]+/g, ".")}@acme.test`;
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO users (email, name, avatar_url, password_hash)
      VALUES (${email}, ${person.name}, ${person.avatar}, ${PASSWORD_HASH_PLACEHOLDER})
      ON CONFLICT (lower(email)) WHERE deleted_at IS NULL
      DO UPDATE SET name = EXCLUDED.name
      RETURNING id`;
    userIds.set(person.name, Number(row!.id));
  }

  for (const [name, userId] of userIds) {
    await sql`
      INSERT INTO memberships (org_id, user_id, role)
      VALUES (${orgId}, ${userId}, ${name === CURRENT_USER.name ? "owner" : "member"})`;
  }
  console.log(`  ${userIds.size} users`);

  const [pipeline] = await sql<{ app_seed_default_pipeline: string }[]>`
    SELECT app_seed_default_pipeline(${orgId})`;
  const pipelineId = Number(pipeline!.app_seed_default_pipeline);

  const stages = await sql<{ id: string; name: string; probability: number }[]>`
    SELECT id, name, probability FROM pipeline_stages
     WHERE pipeline_id = ${pipelineId} AND outcome = 'open' ORDER BY position`;

  let dealCount = 0;
  let activityCount = 0;

  for (const company of COMPANIES) {
    const segment = company.tags.find((t) =>
      ["Enterprise", "Mid-Market", "SMB", "Strategic"].includes(t),
    );

    const [row] = await sql<{ id: string }[]>`
      INSERT INTO companies (org_id, name, segment, owner_id, logo_url)
      VALUES (${orgId}, ${company.name}, ${segment ?? null},
              ${userIds.get(company.owner) ?? null}, ${company.logo ?? null})
      RETURNING id`;
    const companyId = Number(row!.id);

    /*
     * The fixture's `pipelineValue` is split across `openDeals` deals so the
     * aggregate reproduces it. The remainder goes on the first deal rather
     * than being dropped, so the total matches exactly — a seed that is a
     * few cents out makes every later arithmetic test ambiguous.
     */
    const n = Math.max(1, company.openDeals);
    const totalMinor = company.pipelineValue * 100;
    const per = Math.floor(totalMinor / n);
    const remainder = totalMinor - per * n;

    for (let i = 0; i < n; i += 1) {
      const stage = stages[(i + company.name.length) % stages.length]!;
      const value = per + (i === 0 ? remainder : 0);

      // A real date, computed here. An interval expression passed as a
      // parameter is a string, not SQL, and Postgres rejects it.
      const close = new Date(Date.now() + (30 + i * 15) * 86_400_000)
        .toISOString()
        .slice(0, 10);

      await sql`
        INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                           name, value_minor, currency, probability, expected_close)
        VALUES (${orgId}, ${companyId}, ${pipelineId}, ${stage.id},
                ${userIds.get(company.owner) ?? null},
                ${`${company.name} — ${stage.name}`}, ${value}, 'USD',
                ${company.winProbability}, ${close})`;
      dealCount += 1;
    }

    /*
     * Activities, spread backwards from the fixture's `activityDays` so the
     * derived "days since last activity" reproduces what the prototype
     * displayed — and so the window filter has something real to filter on.
     */
    const kinds = ["call", "email", "meeting", "note"] as const;
    const touches = Math.min(12, 4 + company.openDeals);
    for (let i = 0; i < touches; i += 1) {
      // The fixtures all carry a number; `activityDays` is nullable now
      // because a real untouched account has no answer, and the seed simply
      // starts such a company's history today.
      const daysAgo = (company.activityDays ?? 0) + i * 7;
      await sql`
        INSERT INTO activities (org_id, company_id, user_id, kind, subject, occurred_at)
        VALUES (${orgId}, ${companyId}, ${userIds.get(company.owner) ?? null},
                ${kinds[i % kinds.length]},
                ${company.lastInteraction.label},
                now() - make_interval(days => ${daysAgo}::int))`;
      activityCount += 1;
    }

    await sql`
      INSERT INTO contacts (org_id, company_id, name, email, title, is_primary)
      VALUES (${orgId}, ${companyId},
              ${`${company.name} Buyer`},
              ${`buyer@${company.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}.test`},
              'Head of Operations', true)`;
  }

  console.log(`  ${COMPANIES.length} companies, ${dealCount} deals, ${activityCount} activities`);
  console.log(`\norganisation slug: ${ORG_SLUG}  (id ${orgId})`);
  console.log("users have no password — set one through sign-up, or add it here.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
