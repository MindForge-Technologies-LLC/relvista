import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { app, closeAll, truncateAll } from "./harness";
import { databaseHealth, endPool, unscoped } from "@/lib/db/client";
import { GET as health } from "@/app/api/health/route";
import { migrationManifest } from "@/scripts/lib/release-build.mjs";

/**
 * The schema check, against a real ledger, on the two paths that run it.
 *
 * Those paths are `databaseHealth()`, behind `/api/health`, and the cached
 * check in front of every `unscoped` call. The second is the one that matters
 * to a user: `lib/auth/context.ts` resolves who is signed in and which
 * workspaces they belong to through `unscoped`, before any page reads
 * anything. A mismatch there is not a failed health check, it is every
 * signed-in request failing on its first query. (`withOrg` itself has never
 * looked at the ledger — it proves the role, not the schema.)
 *
 * The unit tests in tests/operations pin the rule. These pin what the rule is
 * for: with every migration applied to this database, a build made one
 * migration ago must still be able to work out who is asking — that is the
 * window between `db:migrate` and the release, which used to be an outage —
 * while a build expecting a migration the database does not have must not.
 *
 * `CRM_SCHEMA_DIGEST` is baked into a real artifact at build time; here it is
 * set by hand to stand for builds of different ages. `endPool()` between
 * cases matters: the cached path keeps its verdict per connection string.
 */

type Row = { filename: string; sha256: string };
const digestOf = (rows: Row[]) =>
  createHash("sha256").update(JSON.stringify(rows)).digest("hex");

const shipped = migrationManifest() as Row[];
const thisBuild = digestOf(shipped);
const previousBuild = digestOf(shipped.slice(0, -1));
const nextBuild = digestOf([
  ...shipped,
  { filename: "9999_not_applied_yet.sql", sha256: "f".repeat(64) },
]);

let org: number;
let user: number;
const original = process.env.CRM_SCHEMA_DIGEST;

async function asBuild(digest: string) {
  await endPool();
  process.env.CRM_SCHEMA_DIGEST = digest;
}

// The first thing a signed-in request does, and so the first thing to break.
const whoseWorkspaces = async () =>
  (await unscoped.userOrganisations(user)).map((row) => Number(row.org_id));

beforeAll(async () => {
  await truncateAll();
  const [signup] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  org = Number(signup!.org_id);
  user = Number(signup!.user_id);
});

afterEach(async () => {
  await endPool();
  if (original === undefined) delete process.env.CRM_SCHEMA_DIGEST;
  else process.env.CRM_SCHEMA_DIGEST = original;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("is the ledger this checkout would build against", async () => {
  // If this fails the test database is stale, and nothing below means much.
  const ledger = await app<Row[]>`SELECT * FROM app_release_manifest()`;
  expect(ledger).toHaveLength(shipped.length);
});

it("serves and reports current when the ledger is exactly the build's", async () => {
  await asBuild(thisBuild);
  expect(await databaseHealth()).toBe("current");
  expect(await whoseWorkspaces()).toEqual([org]);
});

it("keeps serving a build made before the newest migration, and says the database is ahead", async () => {
  await asBuild(previousBuild);
  expect(await databaseHealth()).toBe("ahead");
  // The part that used to throw on every signed-in request.
  expect(await whoseWorkspaces()).toEqual([org]);
});

it("refuses a build that expects a migration the database does not have", async () => {
  await asBuild(nextBuild);
  await expect(databaseHealth()).rejects.toThrow("Release schema mismatch");
  // And not only on the health route: nobody can be resolved either.
  await expect(whoseWorkspaces()).rejects.toThrow("Release schema mismatch");
});

it("answers the public health check with one extra word, and only when ahead", async () => {
  // What a monitor sees. `ok` in both passing states, because both serve;
  // `schema` only when there is something to say, so a finished release and
  // an abandoned one do not look the same.
  await asBuild(thisBuild);
  const current = await health();
  expect(current.status).toBe(200);
  expect(await current.json()).toEqual({
    status: "ok",
    release: "development",
    build: "development",
  });

  await asBuild(previousBuild);
  const ahead = await health();
  expect(ahead.status).toBe(200);
  expect(await ahead.json()).toMatchObject({ status: "ok", schema: "ahead" });

  // And still a single word, with nothing about why, when it cannot serve.
  await asBuild(nextBuild);
  const behind = await health();
  expect(behind.status).toBe(503);
  expect(await behind.json()).toEqual({ status: "degraded" });
});

it("does not let a passing verdict outlive the build it was reached for", async () => {
  // A cached "fine" from one digest must not be reused for another.
  await asBuild(previousBuild);
  expect(await whoseWorkspaces()).toEqual([org]);
  await asBuild(nextBuild);
  await expect(whoseWorkspaces()).rejects.toThrow("Release schema mismatch");
});
