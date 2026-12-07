/** Read-only gate: the runtime identity and schema must match this checkout. */
import { Pool } from "pg";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manifestProblems } from "../lib/release-manifest";
async function main() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString)
    throw new Error("DATABASE_URL must identify the target runtime database.");
  const directory = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../db/migrations",
  );
  const files = (await readdir(directory))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const local = await Promise.all(
    files.map(async (filename) => ({
      filename,
      sha256: createHash("sha256")
        .update(await readFile(path.join(directory, filename)))
        .digest("hex"),
    })),
  );
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 10000,
    query_timeout: 15000,
    max: 1,
  });
  try {
    const applied = await pool.query<{ filename: string; sha256: string }>(
      "SELECT * FROM app_release_manifest()",
    );
    const problems = manifestProblems(local, applied.rows);
    if (problems.length) throw new Error(problems.join("\n"));
    console.log(
      `Release schema verified: ${files.length} migration checksums match.`,
    );
  } finally {
    await pool.end();
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "Release check failed.",
  );
  process.exitCode = 1;
});
