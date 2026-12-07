/**
 * The Workers Builds deploy command: migrate, check, deploy, verify — on
 * every push to main, with no person in the loop.
 *
 * It replaces `deploy:blocked`, which made every push build but deploy
 * nothing (refuse-ungated-deploy.mjs explains why that existed). The outages
 * that guard answered were code reaching production before its migration.
 * This closes the same hole the other way round: it applies the migration
 * first, in the same deploy, and only then publishes the code that needs it.
 *
 * ## What it does, in order, stopping at the first failure
 *
 *  1. Deploys only from main. Other branches build and stop here.
 *  2. Needs two build secrets (Cloudflare dashboard → the Worker → Settings →
 *     Build → Variables and secrets): MIGRATE_URL, the migration role's
 *     connection string, and DATABASE_URL, crm_runtime's. Without them it
 *     prints NOT DEPLOYED and exits 0, exactly like the old guard.
 *  2b. Type check (`tsc --noEmit`) and lint. Either failing stops the build
 *     before any migration, so the commit neither changes the schema nor
 *     ships (added 22 Nov 2026; branch rules are not enforced on this plan).
 *  3. Refuses a pending migration that drops or renames anything — the live
 *     build keeps serving against a database that is ahead of it only while
 *     every change is additive. Those go by hand (docs/RUNBOOK.md §3).
 *  4. With NEON_API_KEY / NEON_PROJECT_ID / NEON_BRANCH_ID set, takes today's
 *     backup branch before touching the schema.
 *  5. Applies pending migrations (each with its ledger row, one transaction
 *     each), then `release:check` against the runtime role: tenancy rules
 *     and the schema the artifact was built for.
 *  6. `artifact:check`, then `opennextjs-cloudflare deploy`.
 *  7. Smoke: /api/health must answer ok with this commit and this build.
 *     If it does not, it rolls the Worker back to the previous version and
 *     fails the build. The migration stays: it was additive, and the previous
 *     build tolerates a database that is ahead of it.
 *
 * What it deliberately does not check, unlike `npm run deploy`: that every
 * provider key (Stripe, Resend, Turnstile…) is configured. Those switch
 * features on; the app reports each one missing at /api/ops/readiness rather
 * than failing. Blocking every deploy on them is what kept production two
 * releases behind main.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import {
  applyMigrations,
  destructiveStatements,
  migrationFiles,
  planMigrations,
  readLedger,
} from "./lib/migrations.mjs";

const banner = (title, lines) =>
  console.log(["", "=".repeat(64), `  ${title}`, "=".repeat(64), ...lines.map((l) => `  ${l}`), ""].join("\n"));

function run(bin, args, env = process.env) {
  console.log(`\n$ ${bin} ${args.join(" ")}`);
  const r = spawnSync(bin, args, { stdio: "inherit", env });
  if (r.status !== 0) {
    console.error(`\n${bin} ${args[0] ?? ""} failed (exit ${r.status ?? "signal"}).`);
    process.exit(r.status ?? 1);
  }
}

const branch = process.env.WORKERS_CI_BRANCH;
if (branch && branch !== "main") {
  banner("NOT DEPLOYED — not main", [`Branch ${branch} built successfully; only main deploys.`]);
  process.exit(0);
}

const { MIGRATE_URL, DATABASE_URL } = process.env;
if (!MIGRATE_URL || !DATABASE_URL) {
  banner("NOT DEPLOYED — automatic deploy is not configured yet", [
    "The build passed. To deploy every push to main automatically, add two",
    "build secrets in Cloudflare: Workers & Pages → sales-crm → Settings →",
    "Build → Variables and secrets:",
    "  MIGRATE_URL   connection string of the migration role",
    "  DATABASE_URL  connection string of crm_runtime (from your secret store;",
    "                never open crm_runtime in the Neon console)",
    "See docs/RUNBOOK.md §2.",
  ]);
  process.exit(0);
}

const user = (url) => {
  try {
    return decodeURIComponent(new URL(url).username);
  } catch {
    return "";
  }
};
if (user(DATABASE_URL) !== "crm_runtime") {
  console.error("DATABASE_URL must connect as crm_runtime.");
  process.exit(1);
}
if (user(MIGRATE_URL) === "crm_runtime") {
  console.error("MIGRATE_URL must not be crm_runtime: it cannot (and must not) change the schema.");
  process.exit(1);
}

// --- Code checks, before anything touches the database --------------------
//
// The type check and lint that CI runs, run here as well, because CI runs in
// parallel with this build and cannot stop it: on the free GitHub plan a
// private repository's branch rules are not enforced, so nothing else can
// keep a commit that fails them off production. They run before migrations
// so a commit that fails them cannot change the schema either. The database
// test suite stays in CI only; this build machine has no Postgres.
function gate(title, bin, args) {
  console.log(`\n$ ${bin} ${args.join(" ")}`);
  const r = spawnSync(bin, args, { stdio: "inherit", env: process.env });
  if (r.status !== 0) {
    banner(`NOT DEPLOYED — ${title} failed`, [
      "Nothing was migrated and production is unchanged.",
      `Run \`${bin} ${args.join(" ")}\` locally, fix what it reports, and push again.`,
    ]);
    process.exit(1);
  }
}
gate("type check", "npx", ["--no-install", "tsc", "--noEmit", "-p", "."]);
gate("lint", "npm", ["run", "lint"]);

// --- Migrations ------------------------------------------------------------
const files = migrationFiles("db/migrations");
const client = new pg.Client({ connectionString: MIGRATE_URL });
await client.connect();
// Two pushes in quick succession build in parallel. The lock makes the second
// deploy wait and then read a ledger that already has the first's rows,
// instead of both applying the same migration. Session-level, released when
// the connection closes.
await client.query("SELECT pg_advisory_lock(hashtext('crm-auto-deploy-migrations'))");
let pending;
try {
  const plan = planMigrations(files, await readLedger(client));
  if (plan.changed.length) {
    console.error(
      `Shipped migrations were edited: ${plan.changed.map((f) => f.filename).join(", ")}. Write a new migration instead.`,
    );
    process.exit(1);
  }
  pending = plan.pending;
  const destructive = pending
    .map((f) => [f.filename, destructiveStatements(f.sql)])
    .filter(([, found]) => found.length);
  if (destructive.length) {
    banner("NOT DEPLOYED — a migration removes or renames something", [
      ...destructive.map(([f, found]) => `${f}: ${found.join("; ")}`),
      "The running build may still read what this removes. Release it by hand",
      "with expand → migrate → switch → contract (docs/RUNBOOK.md §3), or mark",
      "a reviewed file with: -- release: reviewed-destructive",
    ]);
    process.exit(1);
  }

  if (pending.length) {
    if (process.env.NEON_API_KEY && process.env.NEON_PROJECT_ID && process.env.NEON_BRANCH_ID)
      run("node", ["scripts/backup-branches.mjs"]);
    else
      console.log("No Neon backup settings; migrating without a fresh backup branch.");
    await applyMigrations(client, pending, (line) => console.log(line));
    console.log(`${pending.length} migration(s) applied.`);
  } else {
    console.log("No pending migrations.");
  }
} finally {
  await client.end();
}

// --- Checks and deploy -----------------------------------------------------
run("npm", ["run", "release:check"]);
run("npm", ["run", "artifact:check"]);
const record = JSON.parse(readFileSync(".open-next/crm-release.json", "utf8"));
run("npx", ["--no-install", "opennextjs-cloudflare", "deploy"]);

// --- Smoke, with automatic rollback ---------------------------------------
const origin =
  process.env.NEXT_PUBLIC_SITE_URL ??
  /"NEXT_PUBLIC_SITE_URL"\s*:\s*"([^"]+)"/.exec(readFileSync("wrangler.jsonc", "utf8"))?.[1];
let healthy = false;
let last = "no response";
for (let attempt = 1; attempt <= 8 && !healthy; attempt++) {
  await new Promise((r) => setTimeout(r, attempt === 1 ? 5000 : 10000));
  try {
    const response = await fetch(new URL("/api/health", origin), {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    last = `${response.status} status=${data.status} release=${data.release}`;
    healthy =
      response.ok &&
      data.status === "ok" &&
      data.release === record.commit &&
      data.build === record.sourceDigest;
  } catch (error) {
    last = error instanceof Error ? error.message : String(error);
  }
  console.log(`health check ${attempt}: ${last}`);
}

if (!healthy) {
  banner("ROLLED BACK — the new version did not pass its health check", [
    `Last answer: ${last}`,
    "The Worker is back on the previous version. Migrations stay applied;",
    "they were additive, and the previous build tolerates them.",
  ]);
  spawnSync("npx", ["--no-install", "wrangler", "rollback", "--yes", "--message", `auto-deploy smoke failed for ${record.commit.slice(0, 7)}`], { stdio: "inherit" });
  process.exit(1);
}

banner("DEPLOYED", [
  `${record.commit.slice(0, 7)} is live at ${origin}`,
  `${pending.length} migration(s) applied; health ok with this build.`,
]);
