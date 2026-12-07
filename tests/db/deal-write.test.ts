import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createDeal, dealDetail, updateDeal } from "@/lib/db/deals";

/**
 * Adding and editing a deal.
 *
 * The board could only move cards between columns. These cover the two
 * writes that make it a board people can work on, and the rules that are
 * easy to get wrong in both: a pipeline inferred from the stage rather than
 * trusted from the caller, a log that says what changed rather than that
 * something did, and nothing written at all when a form is saved untouched.
 */

let acme: number;
let rep: number;
let boss: number;
let acmeCompany: number;
let rival: number;
let rivalCompany: number;
let stages: { id: number; name: string; probability: number }[];

function stage(name: string) {
  const found = stages.find((s) => s.name === name);
  if (!found) throw new Error(`no stage named ${name}`);
  return found;
}

async function activities(dealId: number) {
  return migrator<{ subject: string; kind: string }[]>`
    SELECT subject, kind FROM activities WHERE deal_id = ${dealId}
     ORDER BY id`;
}

async function notifications() {
  return migrator<{ user_id: string | null; message: string }[]>`
    SELECT user_id, message FROM notifications ORDER BY id`;
}

const BASE = {
  revision: 1,
  name: "Platform licence",
  valueMinor: 5_000_000,
  probability: 40,
  expectedClose: null as string | null,
  ownerId: null as number | null,
};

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

  const [second] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('boss@acme.test', 'Acme Boss') RETURNING id`;
  boss = Number(second!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${boss}, 'admin')`;

  const [mine] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Acme Customer') RETURNING id`;
  acmeCompany = Number(mine!.id);

  const [theirs] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${rival}, 'Rival Customer') RETURNING id`;
  rivalCompany = Number(theirs!.id);

  const rows = await migrator<
    { id: string; name: string; probability: number }[]
  >`
    SELECT s.id, s.name, s.probability
      FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${acme} ORDER BY s.position`;
  stages = rows.map((row) => ({ ...row, id: Number(row.id) }));
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("createDeal", () => {
  it("files the deal in the stage's own pipeline", async () => {
    const result = await createDeal(acme, rep, {
      ...BASE,
      companyId: acmeCompany,
      stageId: stage("Discovery").id,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // The caller never sends a pipeline id. It is read from the stage, so a
    // deal cannot be filed on a board its stage does not belong to.
    const [row] = await migrator<{ pipeline_id: string; stage_id: string }[]>`
      SELECT pipeline_id, stage_id FROM deals WHERE id = ${result.dealId}`;
    const [expected] = await migrator<{ pipeline_id: string }[]>`
      SELECT pipeline_id FROM pipeline_stages WHERE id = ${stage("Discovery").id}`;
    expect(row!.pipeline_id).toBe(expected!.pipeline_id);
  });

  it("logs the creation and tells the organisation", async () => {
    const result = await createDeal(acme, rep, {
      ...BASE,
      companyId: acmeCompany,
      stageId: stage("Discovery").id,
    });
    if (!result.ok) throw new Error("create failed");

    expect(await activities(result.dealId)).toEqual([
      { subject: "Created Platform licence", kind: "note" },
    ]);
    expect((await notifications())[0]!.message).toBe(
      "added Platform licence to Acme Customer",
    );
  });

  it("refuses another organisation's account", async () => {
    const result = await createDeal(acme, rep, {
      ...BASE,
      companyId: rivalCompany,
      stageId: stage("Discovery").id,
    });

    // The policy has already removed the row, so this reads as an account
    // that does not exist — the same answer as a deleted one.
    expect(result).toEqual({ ok: false, reason: "no-company" });
  });

  it("refuses a stage that is not there", async () => {
    const result = await createDeal(acme, rep, {
      ...BASE,
      companyId: acmeCompany,
      stageId: 999_999,
    });

    expect(result).toEqual({ ok: false, reason: "no-stage" });
  });
});

describe("updateDeal", () => {
  async function seed() {
    const result = await createDeal(acme, rep, {
      ...BASE,
      companyId: acmeCompany,
      stageId: stage("Discovery").id,
    });
    if (!result.ok) throw new Error("create failed");
    return result.dealId;
  }

  it("writes the change and says what it was", async () => {
    const id = await seed();

    await updateDeal(acme, rep, id, {
      ...BASE,
      valueMinor: 9_000_000,
      expectedClose: "2027-03-31",
    });

    const [row] = await migrator<
      { value_minor: string; expected_close: Date }[]
    >`
      SELECT value_minor, expected_close FROM deals WHERE id = ${id}`;
    expect(Number(row!.value_minor)).toBe(9_000_000);

    const log = await activities(id);
    // "Updated the deal" is a row nobody can learn anything from later.
    expect(log[1]!.subject).toBe(
      "value $50,000.00 → $90,000.00, close date 2027-03-31",
    );
  });

  it("writes nothing when nothing differs", async () => {
    const id = await seed();

    await updateDeal(acme, rep, id, { ...BASE });

    // Only the creation entry. Saving an untouched form should not add to a
    // record other people read.
    expect(await activities(id)).toHaveLength(1);
  });

  it("tells the new owner they have been handed it", async () => {
    const id = await seed();

    await updateDeal(acme, rep, id, { ...BASE, ownerId: boss });

    const told = (await notifications()).filter((n) => n.user_id !== null);
    expect(told).toHaveLength(1);
    expect(Number(told[0]!.user_id)).toBe(boss);
    expect(told[0]!.message).toBe("assigned you Platform licence");
  });

  it("does not notify you about your own deal", async () => {
    const id = await seed();

    await updateDeal(acme, rep, id, { ...BASE, ownerId: rep });

    expect(
      (await notifications()).filter((n) => n.user_id !== null),
    ).toHaveLength(0);
  });

  it("cannot reach another organisation's deal", async () => {
    const id = await seed();

    // Acme's id, read under Rival's scope: no row, so nothing to update.
    expect(
      await updateDeal(rival, rep, id, { ...BASE, valueMinor: 1 }),
    ).toEqual({
      ok: false,
      reason: "not-found",
    });

    const [row] = await migrator<{ value_minor: string }[]>`
      SELECT value_minor FROM deals WHERE id = ${id}`;
    expect(Number(row!.value_minor)).toBe(5_000_000);
  });
});

describe("dealDetail", () => {
  it("carries the stage, the account and the history newest first", async () => {
    const created = await createDeal(acme, rep, {
      ...BASE,
      companyId: acmeCompany,
      stageId: stage("Discovery").id,
    });
    if (!created.ok) throw new Error("create failed");

    await updateDeal(acme, rep, created.dealId, { ...BASE, probability: 75 });

    const detail = (await dealDetail(acme, created.dealId))!;

    expect(detail.stageName).toBe("Discovery");
    expect(detail.companyName).toBe("Acme Customer");
    expect(detail.probability).toBe(75);
    expect(detail.history.map((entry) => entry.subject)).toEqual([
      "probability 40% → 75%",
      "Created Platform licence",
    ]);
    expect(detail.history[0]!.userName).toBe("Acme Rep");
  });

  it("reads another organisation's deal as nothing", async () => {
    const created = await createDeal(acme, rep, {
      ...BASE,
      companyId: acmeCompany,
      stageId: stage("Discovery").id,
    });
    if (!created.ok) throw new Error("create failed");

    expect(await dealDetail(rival, created.dealId)).toBeNull();
  });
});
