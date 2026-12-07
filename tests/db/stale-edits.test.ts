import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createDeal, updateDeal } from "@/lib/db/deals";
import { updateCompany } from "@/lib/db/companies";

/**
 * Two people editing the same record, and the second one losing.
 *
 * `updateDeal` and `updateCompany` take an expected revision and refuse a
 * patch built against an older one. Both guards were written in response to a
 * review finding — the row locks serialized the writes but could not tell a
 * current form from one somebody opened twenty minutes ago — and then neither
 * of them was ever covered. A guard with no test is a guard that works until
 * somebody simplifies it.
 *
 * What makes this worth asserting is not that the second call fails. It is
 * that the first writer's value is still there afterwards: a conflict that
 * reports `conflict` and writes anyway is the bug this exists to prevent, and
 * it would pass a test that only checked the return value.
 *
 * The browser half of the original finding — restoring the losing editor's
 * unsaved input rather than discarding it — is interface behaviour and is not
 * covered here.
 */

let acme: number;
let rep: number;
let acmeCompany: number;
let stageId: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);

  const [mine] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name, segment)
    VALUES (${acme}, 'Northwind', 'SMB') RETURNING id`;
  acmeCompany = Number(mine!.id);

  const [first] = await migrator<{ id: string }[]>`
    SELECT s.id FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${acme} ORDER BY s.position LIMIT 1`;
  stageId = Number(first!.id);
});

const DEAL = {
  revision: 1,
  name: "Platform licence",
  valueMinor: 5_000_000,
  probability: 40,
  expectedClose: null as string | null,
  ownerId: null as number | null,
};

it("refuses a deal edit built against an older revision, and keeps the first value", async () => {
  const created = await createDeal(acme, rep, {
    ...DEAL,
    companyId: acmeCompany,
    stageId,
  });
  if (!created.ok) throw new Error("create failed");

  // Both people loaded the form while the deal was at revision 1.
  const first = await updateDeal(acme, rep, created.dealId, {
    ...DEAL,
    revision: 1,
    valueMinor: 7_500_000,
  });
  const second = await updateDeal(acme, rep, created.dealId, {
    ...DEAL,
    revision: 1,
    valueMinor: 1_200_000,
  });

  expect(first.ok).toBe(true);
  expect(second).toEqual({ ok: false, reason: "conflict" });

  const [row] = await migrator<{ value_minor: string; revision: number }[]>`
    SELECT value_minor, revision FROM deals WHERE id = ${created.dealId}`;
  // The point of the whole guard: the loser wrote nothing.
  expect(Number(row!.value_minor)).toBe(7_500_000);
  // And the revision moved exactly once, so a retry against it can succeed.
  expect(row!.revision).toBe(2);

  const retried = await updateDeal(acme, rep, created.dealId, {
    ...DEAL,
    revision: row!.revision,
    valueMinor: 1_200_000,
  });
  expect(retried.ok).toBe(true);
});

it("refuses an account edit built against an older revision, and keeps the first value", async () => {
  const first = await updateCompany(acme, rep, acmeCompany, {
    revision: 1,
    name: "Northwind Trading",
    segment: "Enterprise",
    ownerId: null,
    logoUrl: null,
  });
  const second = await updateCompany(acme, rep, acmeCompany, {
    revision: 1,
    name: "Northwind Holdings",
    segment: "SMB",
    ownerId: null,
    logoUrl: null,
  });

  expect(first.ok).toBe(true);
  expect(second).toEqual({ ok: false, reason: "conflict" });

  const [row] = await migrator<
    { name: string; segment: string | null; revision: number }[]
  >`SELECT name, segment, revision FROM companies WHERE id = ${acmeCompany}`;
  expect(row!.name).toBe("Northwind Trading");
  expect(row!.segment).toBe("Enterprise");
  expect(row!.revision).toBe(2);
});

it("does not advance the revision when a conflicting edit is refused", async () => {
  /*
   * A guard that bumped the revision on the way out would turn one stale form
   * into an unbreakable loop: every retry would be stale again.
   */
  const before = await migrator<{ revision: number }[]>`
    SELECT revision FROM companies WHERE id = ${acmeCompany}`;

  const refused = await updateCompany(acme, rep, acmeCompany, {
    revision: before[0]!.revision + 5,
    name: "Whatever",
    segment: null,
    ownerId: null,
    logoUrl: null,
  });
  expect(refused).toEqual({ ok: false, reason: "conflict" });

  const after = await migrator<{ revision: number }[]>`
    SELECT revision FROM companies WHERE id = ${acmeCompany}`;
  expect(after[0]!.revision).toBe(before[0]!.revision);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
