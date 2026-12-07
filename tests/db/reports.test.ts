import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { dealsAtRisk, winLoss } from "@/lib/db/reports";
import { listOpenStages } from "@/lib/db/org";

/**
 * The two built-in reports.
 *
 * Both are aggregates over deals, so the things worth defending are the
 * ones aggregates get wrong: a deal counted twice because its account has
 * several activities, an open deal counted as a loss, and a figure that
 * describes another organisation's pipeline.
 */

let acme: number;
let acmeUser: number;
let rival: number;
let openStage: number;
let wonStage: number;
let lostStage: number;
let company: number;
let pipeline: number;

async function outcomeStage(orgId: number, outcome: string) {
  const [row] = await asOrg(
    orgId,
    (tx) => tx<{ id: string }[]>`
      SELECT id FROM pipeline_stages WHERE outcome = ${outcome} ORDER BY position LIMIT 1`,
  );
  return Number(row!.id);
}

/** A deal, placed exactly where the test needs it. */
async function deal(opts: {
  org?: number;
  name: string;
  stage: number;
  valueMinor: number;
  expectedClose?: string | null;
  closedAt?: string | null;
  companyId?: number;
  ownerId?: number | null;
}) {
  const org = opts.org ?? acme;
  await asOrg(org, (tx) => tx`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                       name, value_minor, probability, expected_close, closed_at)
    VALUES (${org}, ${opts.companyId ?? company}, ${pipeline}, ${opts.stage},
            ${opts.ownerId === undefined ? acmeUser : opts.ownerId},
            ${opts.name}, ${opts.valueMinor}, 50,
            ${opts.expectedClose ?? null}::date,
            ${opts.closedAt ?? null}::timestamptz)`);
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeUser = Number(a!.user_id);

  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  rival = Number(r!.org_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  const stages = await listOpenStages(acme);
  openStage = stages[0]!.id;
  pipeline = (await asOrg(acme, (tx) => tx<{ pipeline_id: string }[]>`
    SELECT pipeline_id FROM pipeline_stages WHERE id = ${openStage}`))[0]!.pipeline_id as unknown as number;
  pipeline = Number(pipeline);
  wonStage = await outcomeStage(acme, "won");
  lostStage = await outcomeStage(acme, "lost");

  const [c] = await asOrg(acme, (tx) => tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`);
  company = Number(c!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

/** Keeps the account looking touched, so "quiet" does not fire by accident. */
async function touch(daysAgo: number, companyId?: number, org?: number) {
  const o = org ?? acme;
  await asOrg(o, (tx) => tx`
    INSERT INTO activities (org_id, company_id, user_id, kind, subject, occurred_at)
    VALUES (${o}, ${companyId ?? company}, ${acmeUser}, 'note', 'touch',
            now() - make_interval(days => ${daysAgo}))`);
}

describe("deals at risk", () => {
  it("leaves a healthy deal out of it", async () => {
    await touch(1);
    await deal({ name: "Healthy", stage: openStage, valueMinor: 1000, expectedClose: "2099-01-01" });

    const report = await dealsAtRisk(acme);
    expect(report.deals).toEqual([]);
    expect(report.valueMinor).toBe(0);
  });

  it("flags a deal whose expected close has passed", async () => {
    await touch(1);
    await deal({ name: "Late", stage: openStage, valueMinor: 5000, expectedClose: "2020-01-01" });

    const [row] = (await dealsAtRisk(acme)).deals;
    expect(row!.reasons).toEqual(["overdue"]);
    expect(row!.daysOverdue).toBeGreaterThan(0);
  });

  it("flags a deal nobody gave a close date", async () => {
    await touch(1);
    await deal({ name: "Undated", stage: openStage, valueMinor: 7000, expectedClose: null });

    const [row] = (await dealsAtRisk(acme)).deals;
    // Not "overdue" as well: there is no date for it to be past.
    expect(row!.reasons).toEqual(["no-close-date"]);
  });

  it("flags a deal whose account has gone quiet, and one never touched", async () => {
    await touch(90);
    await deal({ name: "Stale", stage: openStage, valueMinor: 3000, expectedClose: "2099-01-01" });

    const [c2] = await asOrg(acme, (tx) => tx<{ id: string }[]>`
      INSERT INTO companies (org_id, name) VALUES (${acme}, 'Untouched') RETURNING id`);
    await deal({
      name: "Virgin", stage: openStage, valueMinor: 2000,
      expectedClose: "2099-01-01", companyId: Number(c2!.id),
    });

    const report = await dealsAtRisk(acme);
    expect(report.deals.map((d) => d.name).sort()).toEqual(["Stale", "Virgin"]);
    // Never touched is the quietest of all, not an absence of the problem.
    expect(report.deals.every((d) => d.reasons.includes("quiet"))).toBe(true);
    expect(report.counts.quiet).toBe(2);
  });

  it("carries every reason a deal has, not just the first", async () => {
    await touch(90);
    await deal({ name: "Both", stage: openStage, valueMinor: 9000, expectedClose: "2020-01-01" });

    const [row] = (await dealsAtRisk(acme)).deals;
    expect(row!.reasons.sort()).toEqual(["overdue", "quiet"]);
  });

  it("counts a deal once however many activities its account has", async () => {
    // The fan-out trap: a join rather than an aggregate would return this
    // deal three times and treble the value at risk.
    for (const days of [40, 50, 60]) await touch(days);
    await deal({ name: "Stale", stage: openStage, valueMinor: 4000, expectedClose: "2099-01-01" });

    const report = await dealsAtRisk(acme);
    expect(report.deals).toHaveLength(1);
    expect(report.valueMinor).toBe(4000);
  });

  it("ignores deals that have already closed", async () => {
    await touch(90);
    await deal({
      name: "Won", stage: wonStage, valueMinor: 8000,
      expectedClose: "2020-01-01", closedAt: "2026-01-01T00:00:00Z",
    });

    expect((await dealsAtRisk(acme)).deals).toEqual([]);
  });

  it("does not report another organisation's deals", async () => {
    await touch(90);
    await deal({ name: "Acme risk", stage: openStage, valueMinor: 1000, expectedClose: null });

    expect((await dealsAtRisk(rival)).deals).toEqual([]);
  });
});

describe("win and loss", () => {
  it("counts what was decided and works out the rate", async () => {
    await deal({ name: "W1", stage: wonStage, valueMinor: 10_000, closedAt: "2026-11-02T00:00:00Z" });
    await deal({ name: "W2", stage: wonStage, valueMinor: 20_000, closedAt: "2026-11-03T00:00:00Z" });
    await deal({ name: "L1", stage: lostStage, valueMinor: 30_000, closedAt: "2026-11-04T00:00:00Z" });

    const report = await winLoss(acme);
    expect(report.totals.won).toBe(2);
    expect(report.totals.lost).toBe(1);
    expect(report.totals.wonValueMinor).toBe(30_000);
    expect(report.totals.lostValueMinor).toBe(30_000);
    expect(report.totals.winRate).toBe(67);
  });

  it("leaves open deals out of the rate entirely", async () => {
    // An open deal has not been lost. Counting it as one is how a win rate
    // reports a disaster that has not happened.
    await deal({ name: "Open", stage: openStage, valueMinor: 90_000, expectedClose: "2099-01-01" });
    await deal({ name: "W", stage: wonStage, valueMinor: 10_000, closedAt: "2026-11-02T00:00:00Z" });

    const report = await winLoss(acme);
    expect(report.totals.won).toBe(1);
    expect(report.totals.lost).toBe(0);
    expect(report.totals.winRate).toBe(100);
  });

  it("says nothing rather than zero when nothing was decided", async () => {
    const report = await winLoss(acme);
    expect(report.totals.winRate).toBeNull();
    expect(report.byMonth).toEqual([]);
  });

  it("buckets by month and by owner, including nobody", async () => {
    await deal({ name: "W", stage: wonStage, valueMinor: 10_000, closedAt: "2026-11-02T00:00:00Z" });
    await deal({
      name: "L", stage: lostStage, valueMinor: 5_000,
      closedAt: "2026-11-03T00:00:00Z", ownerId: null,
    });

    const report = await winLoss(acme);
    expect(report.byMonth).toHaveLength(1);
    expect(report.byMonth[0]!.key).toBe("2026-11-01");

    const owners = Object.fromEntries(report.byOwner.map((r) => [r.key, r]));
    expect(owners["Acme Rep"]!.won).toBe(1);
    expect(owners["Unassigned"]!.lost).toBe(1);
  });

  it("does not report another organisation's outcomes", async () => {
    await deal({ name: "W", stage: wonStage, valueMinor: 10_000, closedAt: "2026-11-02T00:00:00Z" });

    const report = await winLoss(rival);
    expect(report.totals.won).toBe(0);
    expect(report.byOwner).toEqual([]);
  });
});
