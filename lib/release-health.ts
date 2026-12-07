import "server-only";
import { createHash } from "node:crypto";
import type { MigrationDigest } from "./release-manifest";

/**
 * Does the database have the schema this build was made against?
 *
 * The build records a digest of every migration it shipped with
 * (`scripts/lib/release-build.mjs`). At run time the ledger is hashed the same
 * way and compared, because a healthy connection proves nothing when code was
 * deployed before its SQL — which is how three outages in two days happened.
 *
 * ## Why a database that is ahead is allowed
 *
 * This used to be an exact comparison: the ledger had to be the build's list,
 * no fewer rows and no more. That made the rule easy to state and every
 * migration an outage. `assertRoleIsolates` runs this in front of every
 * `unscoped` call, and `lib/auth/context.ts` works out who is signed in
 * through `unscoped` — so from the moment a migration's ledger row was written
 * until the build expecting it was live, every signed-in request failed on its
 * first query, in any isolate that had not already cached a pass. Public pages
 * kept answering 200. The documented order is migrate first, then release —
 * so the documented order took the app down, each time, for however long the
 * release took. On 14 November that was about to be indefinitely: two
 * migrations were ready and the release that expected them could not pass
 * preflight.
 *
 * The two directions are not the same failure, and only one of them was ever
 * the incident:
 *
 * - **Behind** — the build expects a migration the database does not have.
 *   Code will ask for a table or column that is not there. Always refused.
 * - **Ahead** — the database has everything the build expects, unchanged,
 *   plus migrations that sort after it. That is the first half of a release,
 *   and code written against the older schema keeps working provided the
 *   newer migrations only added things. Allowed, and reported as `"ahead"`
 *   so that it stays visible instead of silent.
 *
 * So the rule is: the build's list must be a *prefix* of the ledger.
 *
 * ## What this gives up
 *
 * A build can no longer tell that a migration it has never seen is one it
 * cannot live with. Dropping or renaming a column the running code reads will
 * not be caught here; it will be caught by the query failing. The control for
 * that is expand → migrate → switch → contract in `docs/RUNBOOK.md` §3, and
 * `release:check`, which still refuses to *deploy* an artifact older than the
 * database. Nothing here checks it for you.
 *
 * ## Why a prefix, and not "contains"
 *
 * Accepting any superset would also accept a row slipped in between two the
 * build knows — `0031b_…` beside `0031_…` and `0032_…`. Migrations are applied
 * in filename order, so a database built that way went through a state the
 * build was never tested against. Anything that sorts before the last expected
 * migration is therefore still a mismatch.
 */
export type ReleaseSchemaState = "current" | "ahead";

const digestOf = (rows: MigrationDigest[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(rows.map(({ filename, sha256 }) => ({ filename, sha256 }))),
    )
    .digest("hex");

/*
 * Code-unit order, not `localeCompare`: it has to be the order the build
 * hashed in, and `migrationManifest()` uses a plain `.sort()`. The two agree
 * for `0001_…`-style names, but "which rows come after" now decides the
 * answer, so it should not depend on a locale.
 */
const byFilename = (a: MigrationDigest, b: MigrationDigest) =>
  a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0;

/**
 * Throws `Release schema mismatch` unless the build's migrations are exactly
 * the first rows of the ledger. Returns whether anything follows them.
 *
 * The build bakes in a digest and not a count, so there is nothing to say
 * where its list ends. Every prefix is tried instead, longest first — the
 * exact match is the normal case and costs one hash. Fifty-odd small hashes in
 * the worst case, on a path whose verdict is cached per connection string.
 *
 * The empty prefix is never tried. A build that somehow shipped with no
 * migrations would otherwise be "ahead" of every database there is, which is
 * the check agreeing to anything — so that build is a mismatch, as it was.
 */
export function verifyReleaseSchema(
  applied: MigrationDigest[],
  expected: string,
): ReleaseSchemaState {
  if (!/^[a-f0-9]{64}$/.test(expected)) throw Error("Release schema mismatch");
  const ledger = [...applied].sort(byFilename);
  for (let known = ledger.length; known >= 1; known--)
    if (digestOf(ledger.slice(0, known)) === expected)
      return known === ledger.length ? "current" : "ahead";
  throw Error("Release schema mismatch");
}
