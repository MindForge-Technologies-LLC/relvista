import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createCompany, listCompanies } from "@/lib/db/companies";
import { listMembers, listOpenStages } from "@/lib/db/org";

/**
 * Creating a company, and the deals its numbers describe.
 *
 * The form asks for a pipeline value, a count of open deals and a win
 * probability. None of those is a column — they are aggregates over `deals`.
 * So the interesting part of "create a company" is that it writes three
 * tables in one transaction and the figures it reports back are the ones a
 * person typed in.
 *
 * These run through the real module as `crm_app` under forced row-level
 * security, which is how the application runs.
 */

let acme: number;
let acmeUser: number;
let stageId: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeUser = Number(a!.user_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  stageId = (await listOpenStages(acme))[0]!.id;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

const BASE = {
  segment: "Enterprise",
  logoUrl: null,
  dealLabel: "New Logo",
  interactionDate: null,
  interactionLabel: null,
};

describe("creating a company", () => {
  it("stores it and reports it back through the list", async () => {
    await createCompany(acme, acmeUser, {
      ...BASE,
      name: "Northwind",
      ownerId: acmeUser,
      pipelineValueMinor: 400_000_00,
      openDeals: 2,
      winProbability: 40,
      stageId,
    });

    const [company] = (await listCompanies(acme)).rows;
    expect(company!.name).toBe("Northwind");
    expect(company!.segment).toBe("Enterprise");
    expect(company!.ownerName).toBe("Acme Rep");
    expect(company!.openDeals).toBe(2);
    expect(company!.pipelineValueMinor).toBe(400_000_00);
    expect(company!.winProbability).toBe(40);
  });

  it("splits the value so the total matches to the cent", async () => {
    // 1000.00 over 3 deals does not divide evenly. The remainder has to land
    // somewhere, or the company is worth less than the number typed in.
    await createCompany(acme, acmeUser, {
      ...BASE,
      name: "Oddly Divisible",
      ownerId: null,
      pipelineValueMinor: 100_000,
      openDeals: 3,
      winProbability: 50,
      stageId,
    });

    const values = await asOrg(
      acme,
      (tx) => tx<{ value_minor: string }[]>`SELECT value_minor FROM deals ORDER BY value_minor DESC`,
    );

    expect(values).toHaveLength(3);
    expect(values.reduce((sum, v) => sum + Number(v.value_minor), 0)).toBe(100_000);
    expect(values.map((v) => Number(v.value_minor))).toEqual([33_334, 33_333, 33_333]);
  });

  it("creates no deals when none were asked for", async () => {
    await createCompany(acme, acmeUser, {
      ...BASE,
      name: "Just A Name",
      ownerId: null,
      pipelineValueMinor: 0,
      openDeals: 0,
      winProbability: 0,
      stageId,
    });

    const deals = await asOrg(acme, (tx) => tx`SELECT id FROM deals`);
    expect(deals).toHaveLength(0);

    const [company] = (await listCompanies(acme)).rows;
    expect(company!.name).toBe("Just A Name");
    expect(company!.pipelineValueMinor).toBe(0);
  });

  it("logs the opening interaction against the company", async () => {
    await createCompany(acme, acmeUser, {
      ...BASE,
      name: "Logged Co",
      ownerId: acmeUser,
      pipelineValueMinor: 1000,
      openDeals: 1,
      winProbability: 10,
      stageId,
      interactionLabel: "Discovery",
      interactionDate: "2026-03-04T12:00:00.000Z",
    });

    const logged = await asOrg(
      acme,
      (tx) => tx<{ kind: string; subject: string; occurred_at: Date }[]>`
        SELECT kind, subject, occurred_at FROM activities`,
    );

    expect(logged).toHaveLength(1);
    expect(logged[0]!.subject).toBe("Discovery");
    // The date the person chose, not the moment the row was written.
    expect(logged[0]!.occurred_at.toISOString()).toBe("2026-03-04T12:00:00.000Z");
  });

  it("writes nothing at all when the stage is not usable", async () => {
    const closed = await asOrg(
      acme,
      (tx) => tx<{ id: string }[]>`
        SELECT id FROM pipeline_stages WHERE outcome = 'won' LIMIT 1`,
    );

    await expect(
      createCompany(acme, acmeUser, {
        ...BASE,
        name: "Never Committed",
        ownerId: null,
        pipelineValueMinor: 5000,
        openDeals: 1,
        winProbability: 50,
        stageId: Number(closed[0]!.id),
      }),
    ).rejects.toThrow(/pipeline stage/i);

    /*
     * The company insert ran before the stage was checked. If the transaction
     * did not roll back it would survive, and the account would show a
     * company nobody created — worse than the failure, because it looks real.
     */
    expect((await listCompanies(acme)).rows).toHaveLength(0);
  });

  it("belongs to the organisation that created it and no other", async () => {
    const [r] = await app<{ org_id: string }[]>`
      SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
    const rival = Number(r!.org_id);

    await createCompany(acme, acmeUser, {
      ...BASE,
      name: "Acme Only",
      ownerId: null,
      pipelineValueMinor: 1000,
      openDeals: 1,
      winProbability: 50,
      stageId,
    });

    expect((await listCompanies(acme)).rows.map((c) => c.name)).toEqual([
      "Acme Only",
    ]);
    expect((await listCompanies(rival)).rows).toEqual([]);

    // And the ground truth, read with BYPASSRLS, agrees there is exactly one.
    const all = await migrator<{ org_id: string }[]>`SELECT org_id FROM companies`;
    expect(all).toHaveLength(1);
    expect(Number(all[0]!.org_id)).toBe(acme);
  });
});

describe("the people a company can be assigned to", () => {
  it("lists this organisation's members, not a fixture", async () => {
    const members = await listMembers(acme);
    expect(members.map((m) => m.email)).toEqual(["rep@acme.test"]);
    expect(members[0]!.role).toBe("owner");
  });
});
