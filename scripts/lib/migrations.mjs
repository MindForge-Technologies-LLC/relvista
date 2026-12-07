/**
 * Migrations from Node, with the same rules as scripts/migrate.sh.
 *
 * The automatic deploy (scripts/auto-deploy.mjs) runs inside Cloudflare's
 * build image, which is not guaranteed to have psql. Everything here mirrors
 * migrate.sh exactly — filename order, sha256 of the file's bytes, a hard stop
 * on a changed shipped file, each migration and its ledger row committed in
 * one transaction, and the crm_app → crm_runtime substitution for 0001–0023 —
 * so either tool can be used against the same database.
 *
 * It adds one rule migrate.sh does not need, because a person runs that one:
 * the automatic path refuses a migration that removes or renames anything.
 * The live build tolerates a database that is *ahead* of it only while every
 * change is additive (lib/release-health.ts); a drop or rename that the
 * running code still reads has to go through expand → migrate → switch →
 * contract by hand (docs/RUNBOOK.md §3). A reviewed exception is marked in
 * the file itself with `-- release: reviewed-destructive`.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The SQL to execute for a migration file, as migration-sql.mjs renders it. */
export function renderMigration(filename, sql) {
  const version = Number(filename.slice(0, 4));
  // Compatibility for replaying immutable pre-cutover migrations. Never
  // recreate crm_app, even as NOLOGIN: on Neon that name was compromised.
  return version >= 1 && version <= 23
    ? sql.replace(/\bcrm_app\b/g, "crm_runtime")
    : sql;
}

export const REVIEWED_DESTRUCTIVE = "-- release: reviewed-destructive";

/** Statements that remove or rename something live code may still read. */
export function destructiveStatements(sql) {
  if (sql.includes(REVIEWED_DESTRUCTIVE)) return [];
  const code = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    // Function bodies are replaced wholesale and may legitimately contain
    // DELETE inside a SECURITY DEFINER routine; they are not schema removal.
    .replace(/\$\$[\s\S]*?\$\$/g, " ");
  const patterns = [
    /\bDROP\s+(TABLE|SCHEMA|VIEW|MATERIALIZED\s+VIEW|TYPE|FUNCTION|PROCEDURE|SEQUENCE|DOMAIN|EXTENSION)\b/gi,
    /\bALTER\s+TABLE\b[^;]*\bDROP\s+(?!CONSTRAINT\b)(?:COLUMN\s+)?(?!IF\b)\w+/gi,
    /\bRENAME\b/gi,
    /\bALTER\s+COLUMN\s+\w+\s+(SET\s+DATA\s+)?TYPE\b/gi,
    /\bTRUNCATE\b/gi,
    /\bDELETE\s+FROM\b/gi,
  ];
  const found = [];
  for (const pattern of patterns)
    for (const match of code.matchAll(pattern))
      found.push(match[0].replace(/\s+/g, " ").trim());
  return found;
}

export function migrationFiles(dir) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((filename) => {
      const bytes = readFileSync(join(dir, filename));
      return { filename, sha256: sha256(bytes), sql: bytes.toString("utf8") };
    });
}

/** Which files are pending, and which shipped ones have been edited. */
export function planMigrations(files, ledger) {
  const applied = new Map(ledger.map((r) => [r.filename, r.sha256]));
  const changed = files.filter(
    (f) => applied.has(f.filename) && applied.get(f.filename) !== f.sha256,
  );
  const pending = files.filter((f) => !applied.has(f.filename));
  const known = new Set(files.map((f) => f.filename));
  const unknown = ledger.filter((r) => !known.has(r.filename));
  return { pending, changed, unknown };
}

export async function readLedger(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename   text PRIMARY KEY,
    sha256     text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  return (
    await client.query("SELECT filename, sha256 FROM schema_migrations ORDER BY filename")
  ).rows;
}

/** Apply each pending migration with its ledger row, in one transaction each. */
export async function applyMigrations(client, pending, log = () => {}) {
  for (const file of pending) {
    log(`applying ${file.filename}`);
    await client.query("BEGIN");
    try {
      await client.query(renderMigration(file.filename, file.sql));
      await client.query(
        "INSERT INTO schema_migrations (filename, sha256) VALUES ($1, $2)",
        [file.filename, file.sha256],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
}
