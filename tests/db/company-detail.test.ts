import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, truncateAll, type Sql } from "./harness";
import { endPool } from "@/lib/db/client";
import { companyDetail } from "@/lib/db/company-detail";
import { listOpenStages } from "@/lib/db/org";

/**
 * The figures behind the company detail panel.
 *
 * Every one of them used to be a constant times a fixture column, so the
 * tests worth having are the ones a formula would have passed by accident:
 * that a share is a share of money rather than of deal count, that the
 * window selector changes the answer, that the headline equals the sum of
 * the bars under it, and that another tenant's account is not an account.
 *
 * The fixtures are written through `asOrg`, which is the application's own
 * scope — an insert on the pooled `app` connection outside one is refused by
 * the policy, as it should be.
 */

let acme: number;
let other: number;

type Stage = { id: number; name: string; probability: number; pipelineId: number };
let stages: Stage[];
let otherStages: Stage[];

/** Minor units, so the numbers below read as dollars. */
const K = 100_000;

async function company(tx: Sql, orgId: number, name: string) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${orgId}, ${name}) RETURNING id`;
  return Number(row!.id);
}

async function deal(
  tx: Sql,
  orgId: number,
  companyId: number,
  stage: Stage,
  valueMinor: number,
  probability: number,
) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name,
                       value_minor, probability)
    VALUES (${orgId}, ${companyId}, ${stage.pipelineId}, ${stage.id},
            ${`${stage.name} deal`}, ${valueMinor}, ${probability})
    RETURNING id`;
  return Number(row!.id);
}

/** `daysAgo` so a test can straddle a window boundary on purpose. */
async function activity(
  tx: Sql,
  orgId: number,
  companyId: number,
  kind: string,
  daysAgo: number,
) {
  await tx`
    INSERT INTO activities (org_id, company_id, kind, subject, occurred_at)
    VALUES (${orgId}, ${companyId}, ${kind}, ${`${kind} ${daysAgo}d`},
            now() - make_interval(days => ${daysAgo}))`;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);

  const [b] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(other, (tx) => tx`SELECT app_seed_default_pipeline(${other})`);

  stages = await listOpenStages(acme);
  otherStages = await listOpenStages(other);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("companyDetail", () => {
  it("reports every open stage of the board, including the empty ones", async () => {
    const id = await asOrg(acme, async (tx) => {
      const c = await company(tx, acme, "Northwind");
      await deal(tx, acme, c, stages[0]!, 50 * K, 10);
      return c;
    });

    const detail = (await companyDetail(acme, id, 30))!;

    // The whole default board, not just the stage with a deal in it: an
    // empty Negotiation is the finding, not an omission.
    expect(detail.stages.map((s) => s.name)).toEqual(stages.map((s) => s.name));
    expect(detail.stages.filter((s) => s.deals > 0)).toHaveLength(1);
    expect(detail.stages.find((s) => s.name === stages[0]!.name)!.deals).toBe(1);
  });

  it("weighs a stage by its money, not by its deal count", async () => {
    const early = stages[0]!;
    const late = stages[stages.length - 1]!;

    const id = await asOrg(acme, async (tx) => {
      const c = await company(tx, acme, "Contoso");
      // Six small deals early, one big one late. By count the board looks
      // top-heavy; by value it is one deal away from done.
      for (let i = 0; i < 6; i += 1) await deal(tx, acme, c, early, 5 * K, 10);
      await deal(tx, acme, c, late, 570 * K, 80);
      return c;
    });

    const detail = (await companyDetail(acme, id, 30))!;
    const earlyRow = detail.stages.find((s) => s.name === early.name)!;
    const lateRow = detail.stages.find((s) => s.name === late.name)!;

    expect(earlyRow.deals).toBe(6);
    expect(lateRow.deals).toBe(1);
    // 30k of 600k, and 570k of 600k.
    expect(earlyRow.sharePercent).toBe(5);
    expect(lateRow.sharePercent).toBe(95);
  });

  it("weights win probability by value", async () => {
    const id = await asOrg(acme, async (tx) => {
      const c = await company(tx, acme, "Globex");
      await deal(tx, acme, c, stages[0]!, 900 * K, 90);
      await deal(tx, acme, c, stages[1]!, 100 * K, 10);
      return c;
    });

    const detail = (await companyDetail(acme, id, 30))!;

    // (900×90 + 100×10) / 1000 = 82. The plain mean would be 50.
    expect(detail.winProbability).toBe(82);
    expect(detail.openDeals).toBe(2);
    expect(detail.openValueMinor).toBe(1000 * K);
  });

  it("ignores closed and deleted deals", async () => {
    const id = await asOrg(acme, async (tx) => {
      const c = await company(tx, acme, "Initech");
      await deal(tx, acme, c, stages[0]!, 100 * K, 50);

      const closed = await deal(tx, acme, c, stages[1]!, 400 * K, 50);
      await tx`UPDATE deals SET closed_at = now() WHERE id = ${closed}`;

      const gone = await deal(tx, acme, c, stages[1]!, 800 * K, 50);
      await tx`UPDATE deals SET deleted_at = now() WHERE id = ${gone}`;

      return c;
    });

    const detail = (await companyDetail(acme, id, 30))!;

    expect(detail.openDeals).toBe(1);
    expect(detail.openValueMinor).toBe(100 * K);
  });

  it("has nothing to say about an account with no open deals", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Dormant"));

    const detail = (await companyDetail(acme, id, 30))!;

    // No board, rather than every board in the workspace.
    expect(detail.stages).toEqual([]);
    expect(detail.openDeals).toBe(0);
    expect(detail.winProbability).toBe(0);
  });

  it("counts activity by kind inside the window and not outside it", async () => {
    const id = await asOrg(acme, async (tx) => {
      const c = await company(tx, acme, "Umbrella");
      await activity(tx, acme, c, "email", 1);
      await activity(tx, acme, c, "email", 2);
      await activity(tx, acme, c, "meeting", 3);
      await activity(tx, acme, c, "call", 40);
      await activity(tx, acme, c, "note", 200);
      return c;
    });

    const week = (await companyDetail(acme, id, 7))!;
    expect(week.activity).toMatchObject({
      total: 3,
      emails: 2,
      meetings: 1,
      calls: 0,
      notes: 0,
    });

    // The selector is the whole point: a wider window has to find more.
    const quarter = (await companyDetail(acme, id, 90))!;
    expect(quarter.activity).toMatchObject({ total: 4, calls: 1 });

    // 200 days ago is outside every window offered.
    expect(quarter.activity.notes).toBe(0);
  });

  it("keeps the headline equal to the sum of the chart", async () => {
    const id = await asOrg(acme, async (tx) => {
      const c = await company(tx, acme, "Stark");
      // Including today and the window's first day, the two places a
      // rolling total and a bucketed chart drift apart.
      for (const d of [0, 1, 6, 7, 20, 29, 45, 88]) {
        await activity(tx, acme, c, "email", d);
      }
      return c;
    });

    for (const days of [7, 30, 90] as const) {
      const detail = (await companyDetail(acme, id, days))!;
      const summed = detail.trend.reduce((total, n) => total + n, 0);
      expect(summed).toBe(detail.activity.total);
    }
  });

  it("buckets by day for a short window and by week for a long one", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Wayne"));

    const week = (await companyDetail(acme, id, 7))!;
    expect(week.bucket).toBe("day");
    expect(week.trend).toHaveLength(7);

    const month = (await companyDetail(acme, id, 30))!;
    expect(month.bucket).toBe("day");
    expect(month.trend).toHaveLength(30);

    const quarter = (await companyDetail(acme, id, 90))!;
    expect(quarter.bucket).toBe("week");
    // Thirteen weeks, or fourteen when the window opens mid-week.
    expect(quarter.trend.length).toBeGreaterThanOrEqual(13);
    expect(quarter.trend.length).toBeLessThanOrEqual(14);
  });

  it("shows only the boards this account is actually on", async () => {
    const id = await asOrg(acme, async (tx) => {
      const [p] = await tx<{ id: string }[]>`
        INSERT INTO pipelines (org_id, name, position)
        VALUES (${acme}, 'Partnerships', 9) RETURNING id`;
      await tx`
        INSERT INTO pipeline_stages (org_id, pipeline_id, name, position, probability)
        VALUES (${acme}, ${Number(p!.id)}, 'Intro', 0, 20)`;

      const c = await company(tx, acme, "Hooli");
      await deal(tx, acme, c, stages[0]!, 10 * K, 10);
      return c;
    });

    const detail = (await companyDetail(acme, id, 30))!;

    // The second pipeline exists and has an open stage, but this account has
    // no deal on it — so it is another team's board, not this one's.
    expect(detail.stages.some((s) => s.name === "Intro")).toBe(false);
  });

  it("reads another organisation's account as nothing", async () => {
    const theirs = await asOrg(other, async (tx) => {
      const c = await company(tx, other, "Not Yours");
      await deal(tx, other, c, otherStages[0]!, 10 * K, 50);
      return c;
    });

    // Same id, wrong tenant: null, which is what a missing row answers too.
    expect(await companyDetail(acme, theirs, 30)).toBeNull();
  });
});
