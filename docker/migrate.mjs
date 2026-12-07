// Applies pending migrations (db/migrations) as crm_migrator, the same way the Cloudflare deploy does
// (scripts/lib/migrations.mjs): one transaction per file with its ledger row, and a hard stop if a migration
// that was already applied has been edited. Safe to run on every start; with nothing pending it does nothing.
import pg from "pg";
import { applyMigrations, migrationFiles, planMigrations, readLedger } from "../scripts/lib/migrations.mjs";

const url = process.env.MIGRATE_URL;
if (!url) throw new Error("MIGRATE_URL is not set");

const client = new pg.Client({ connectionString: url });
for (let attempt = 1; ; attempt++) {
  try {
    await client.connect();
    break;
  } catch (error) {
    if (attempt >= 30) throw error;
    console.log(`waiting for the database (${attempt})`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
try {
  await client.query("SELECT pg_advisory_lock(hashtext('relvista-migrations'))");
  const plan = planMigrations(migrationFiles("db/migrations"), await readLedger(client));
  if (plan.changed.length) {
    console.error(`Applied migrations were edited: ${plan.changed.map((f) => f.filename).join(", ")}.`);
    process.exit(1);
  }
  await applyMigrations(client, plan.pending, (line) => console.log(line));
  console.log(`${plan.pending.length} migration(s) applied; schema up to date.`);
} finally {
  await client.end();
}
