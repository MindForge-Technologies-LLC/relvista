import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { listActivities } from "@/lib/db/activities";
import { reviewSummary } from "@/lib/db/opportunities";
import { upcomingRenewals } from "@/lib/db/renewals";
import {
  loadSampleData,
  removeSampleData,
  sampleDataState,
} from "@/lib/db/sample-data";

/**
 * A fictional pipeline that can be put in and taken out again.
 *
 * Fictional deals share a forecast with real ones, so the properties worth
 * pinning are the ones that keep the two apart: it loads only into an empty
 * workspace, it loads once, it actually produces the situations the product
 * exists to surface, and removing it takes everything out of every list —
 * without deleting anything, because nothing here can.
 */

let acme: number;
let rep: number;
let rival: number;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);
  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  rival = Number(r!.org_id);
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(rival, (tx) => tx`SELECT app_seed_default_pipeline(${rival})`);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("offers itself to an empty workspace and to nobody else", async () => {
  expect(await sampleDataState(acme)).toEqual({ present: false, empty: true });

  await migrator`INSERT INTO companies (org_id, name) VALUES (${acme}, 'A real customer')`;
  expect(await sampleDataState(acme)).toEqual({ present: false, empty: false });

  // Sample accounts mixed into real ones would corrupt the totals the product
  // is selling, so the offer is withdrawn and the load is refused.
  const refused = await loadSampleData(acme, rep);
  expect(refused.ok).toBe(false);
  const [count] = await migrator<{ n: string }[]>`
    SELECT count(*) AS n FROM companies WHERE org_id = ${acme}`;
  expect(Number(count!.n)).toBe(1);
});

it("loads the situations the review exists to surface", async () => {
  expect((await loadSampleData(acme, rep)).ok).toBe(true);
  expect(await sampleDataState(acme)).toEqual({ present: true, empty: false });

  const summary = await reviewSummary(acme);
  // Four open deals: one on track, one undated, one late, one postponed twice.
  expect(summary.open).toBe(4);
  expect(summary.overdueClose).toBe(1);
  expect(summary.noCloseDate).toBe(1);
  // The slippage is real history — written by the trigger from two updates —
  // rather than a figure the loader asserted.
  expect(summary.slipped).toBe(1);
  expect(summary.noNextAction).toBe(2);
  expect(summary.overdueAction).toBe(1);

  // And the won deal is renewing inside the reminder window.
  const renewals = await upcomingRenewals(acme);
  expect(renewals).toHaveLength(1);
  expect(renewals[0]!.name).toBe("Product discovery");
});

it("keeps exact minor units and marks every account as sample", async () => {
  await loadSampleData(acme, rep);
  const companies = await migrator<{ is_sample: boolean }[]>`
    SELECT is_sample FROM companies WHERE org_id = ${acme}`;
  expect(companies).toHaveLength(5);
  expect(companies.every((c) => c.is_sample)).toBe(true);
  const [total] = await migrator<{ minor: string }[]>`
    SELECT sum(value_minor)::text AS minor FROM deals WHERE org_id = ${acme}`;
  // 18,000 + 32,000 + 24,000 + 46,000 + 12,000, in cents.
  expect(total!.minor).toBe("13200000");
});

it("does not load twice", async () => {
  expect((await loadSampleData(acme, rep)).ok).toBe(true);
  expect((await loadSampleData(acme, rep)).ok).toBe(false);
  const [count] = await migrator<{ n: string }[]>`
    SELECT count(*) AS n FROM companies WHERE org_id = ${acme}`;
  expect(Number(count!.n)).toBe(5);
});

it("removes everything from every list without deleting any of it", async () => {
  await loadSampleData(acme, rep);
  const before = await migrator<{ n: string }[]>`
    SELECT count(*) AS n FROM activities WHERE org_id = ${acme}`;

  expect((await removeSampleData(acme, rep)).ok).toBe(true);

  // Gone from the review, the renewals list and the activity feed…
  expect((await reviewSummary(acme)).open).toBe(0);
  expect(await upcomingRenewals(acme)).toHaveLength(0);
  expect(await listActivities(acme)).toHaveLength(0);
  expect(await sampleDataState(acme)).toEqual({ present: false, empty: true });

  // …and still in the database: archived rows, and history that stays written.
  const live = await migrator<{ n: string }[]>`
    SELECT (SELECT count(*) FROM companies WHERE org_id = ${acme} AND deleted_at IS NULL)
         + (SELECT count(*) FROM deals WHERE org_id = ${acme} AND deleted_at IS NULL)
         + (SELECT count(*) FROM contacts WHERE org_id = ${acme} AND deleted_at IS NULL)
         + (SELECT count(*) FROM tasks WHERE org_id = ${acme} AND deleted_at IS NULL) AS n`;
  expect(Number(live[0]!.n)).toBe(0);
  const kept = await migrator<{ n: string }[]>`
    SELECT count(*) AS n FROM companies WHERE org_id = ${acme}`;
  expect(Number(kept[0]!.n)).toBe(5);
  const after = await migrator<{ n: string }[]>`
    SELECT count(*) AS n FROM activities WHERE org_id = ${acme}`;
  expect(Number(after[0]!.n)).toBe(Number(before[0]!.n));

  // An empty workspace again, so it can be loaded again.
  expect((await loadSampleData(acme, rep)).ok).toBe(true);
});

it("says so when there is nothing to remove", async () => {
  expect((await removeSampleData(acme, rep)).ok).toBe(false);
});

it("stays inside the workspace that asked for it", async () => {
  await loadSampleData(acme, rep);
  expect(await sampleDataState(rival)).toEqual({ present: false, empty: true });
  expect((await reviewSummary(rival)).open).toBe(0);
});
