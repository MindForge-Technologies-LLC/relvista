import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool, withOrg } from "@/lib/db/client";
import { createDeal, dealDetail, moveDeal, updateDeal } from "@/lib/db/deals";
import { slippingDeals, SLIPPAGE_LIMIT } from "@/lib/db/slippage";

let org: number, actor: number, rival: number, company: number, deal: number;
let stages: { id: number; name: string; pipelineId: number }[];
const fields = {
  name: "Renewal",
  valueMinor: 12345,
  probability: 30,
  expectedClose: "2030-01-01",
  ownerId: null,
};

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT * FROM app_signup('History', 'history', 'history@example.test', 'Reviewer')`;
  org = Number(a!.org_id);
  actor = Number(a!.user_id);
  const [b] = await app<{ org_id: string }[]>`
    SELECT * FROM app_signup('Rival', 'rival', 'rival@example.test', 'Rival')`;
  rival = Number(b!.org_id);
  await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
  const rows = await asOrg(
    org,
    (tx) => tx<{ id: string; name: string; pipeline_id: string }[]>`
    SELECT id, name, pipeline_id FROM pipeline_stages WHERE outcome = 'open' ORDER BY position`,
  );
  stages = rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    pipelineId: Number(r.pipeline_id),
  }));
  const [c] = await asOrg(
    org,
    (tx) => tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${org}, 'Customer') RETURNING id`,
  );
  company = Number(c!.id);
  const result = await createDeal(org, actor, {
    ...fields,
    companyId: company,
    stageId: stages[0]!.id,
  });
  if (!result.ok) throw new Error(result.reason);
  deal = result.dealId;
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("structured deal history", () => {
  it("records the actual before/after stage and actor, preserving stage names", async () => {
    await moveDeal(org, actor, deal, stages[1]!.id);
    await asOrg(
      org,
      (tx) =>
        tx`UPDATE pipeline_stages SET name = 'Renamed' WHERE id = ${stages[0]!.id}`,
    );
    const detail = await dealDetail(org, deal);
    expect(detail!.changes).toHaveLength(1);
    expect(detail!.changes[0]).toMatchObject({
      oldStageName: stages[0]!.name,
      newStageName: stages[1]!.name,
      actorName: "Reviewer",
      oldExpectedClose: "2030-01-01",
      newExpectedClose: "2030-01-01",
    });
  });

  it("does not invent history for creation or an unchanged save", async () => {
    await updateDeal(org, actor, deal, {
      ...fields,
      revision: (await dealDetail(org, deal))!.revision,
    });
    await moveDeal(org, actor, deal, stages[0]!.id);
    expect((await dealDetail(org, deal))!.changes).toEqual([]);
  });

  it("rolls history back with a failed deal edit", async () => {
    await expect(
      withOrg(
        org,
        async (tx) => {
          await tx.query(
            "UPDATE deals SET expected_close = '2030-02-01' WHERE id = $1",
            [deal],
          );
          throw new Error("abort edit");
        },
        actor,
      ),
    ).rejects.toThrow("abort edit");
    expect((await dealDetail(org, deal))!.changes).toEqual([]);
  });

  it("isolates history and refuses fabrication, updates, and deletion", async () => {
    await moveDeal(org, actor, deal, stages[1]!.id);
    expect(await app`SELECT * FROM deal_changes`).toEqual([]);
    expect(await asOrg(rival, (tx) => tx`SELECT * FROM deal_changes`)).toEqual(
      [],
    );
    expect(await dealDetail(rival, deal)).toBeNull();
    await expect(
      asOrg(org, (tx) => tx`UPDATE deal_changes SET old_stage_name = 'Fake'`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asOrg(org, (tx) => tx`DELETE FROM deal_changes`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asOrg(
        org,
        (tx) => tx`INSERT INTO deal_changes SELECT * FROM deal_changes`,
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("slippage", () => {
  it("counts postponements rather than overdue dates or net date movement", async () => {
    for (const expectedClose of ["2030-01-10", "2030-01-12", "2030-01-05"]) {
      await updateDeal(org, actor, deal, {
        ...fields,
        revision: (await dealDetail(org, deal))!.revision,
        expectedClose,
      });
    }
    const report = await slippingDeals(org);
    expect(report).toMatchObject({
      matched: 1,
      postponements: 2,
      daysPushed: 11,
    });
    expect(report.deals[0]).toMatchObject({
      previousClose: "2030-01-10",
      postponedTo: "2030-01-12",
      expectedClose: "2030-01-05",
      valueMinor: "12345",
    });
    expect((await slippingDeals(rival)).matched).toBe(0);
  });

  it("records setting/removing dates without inventing days pushed", async () => {
    await updateDeal(org, actor, deal, {
      ...fields,
      revision: (await dealDetail(org, deal))!.revision,
      expectedClose: null,
    });
    await updateDeal(org, actor, deal, {
      ...fields,
      revision: (await dealDetail(org, deal))!.revision,
      expectedClose: "2030-02-01",
    });
    expect((await dealDetail(org, deal))!.changes).toHaveLength(2);
    expect((await slippingDeals(org)).matched).toBe(0);
  });

  it("excludes closed deals, archived companies, and changes outside the period", async () => {
    await updateDeal(org, actor, deal, {
      ...fields,
      revision: (await dealDetail(org, deal))!.revision,
      expectedClose: "2030-02-01",
    });
    await migrator`UPDATE deal_changes SET changed_at = now() - interval '91 days'`;
    expect((await slippingDeals(org)).matched).toBe(0);
    await updateDeal(org, actor, deal, {
      ...fields,
      revision: (await dealDetail(org, deal))!.revision,
      expectedClose: "2030-03-01",
    });
    await asOrg(
      org,
      (tx) => tx`UPDATE companies SET deleted_at = now() WHERE id = ${company}`,
    );
    expect((await slippingDeals(org)).matched).toBe(0);
    await asOrg(
      org,
      (tx) => tx`UPDATE companies SET deleted_at = NULL WHERE id = ${company}`,
    );
    const [won] = await asOrg(
      org,
      (tx) =>
        tx<
          { id: string }[]
        >`SELECT id FROM pipeline_stages WHERE outcome = 'won' LIMIT 1`,
    );
    await moveDeal(org, actor, deal, Number(won!.id));
    expect((await slippingDeals(org)).matched).toBe(0);
  });

  it("keeps totals complete when the visible table is capped", async () => {
    await asOrg(
      org,
      (tx) => tx`
      INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name, value_minor, probability, expected_close)
      SELECT ${org}, ${company}, ${stages[0]!.pipelineId}, ${stages[0]!.id},
             'Extra ' || n, 100, 30, '2030-01-01'::date
        FROM generate_series(1, ${SLIPPAGE_LIMIT}) n`,
    );
    await asOrg(
      org,
      (tx) => tx`UPDATE deals SET expected_close = '2030-01-02'`,
    );
    const report = await slippingDeals(org);
    expect(report.deals).toHaveLength(SLIPPAGE_LIMIT);
    expect(report.matched).toBe(SLIPPAGE_LIMIT + 1);
    expect(report.daysPushed).toBe(SLIPPAGE_LIMIT + 1);
  });
});
