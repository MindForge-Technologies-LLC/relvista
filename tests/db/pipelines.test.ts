import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createPipeline, listPipelines } from "@/lib/db/pipelines";
import { loadBoard } from "@/lib/db/deals";

/**
 * Several pipelines per organisation.
 *
 * The schema always allowed it — `deals.pipeline_id` has been there since
 * 0002 — but nothing could create one, so the three pipelines in the sidebar
 * were labels over a single board. These cover the part that is easy to get
 * wrong: which board a request gets, and whether one organisation can reach
 * another's.
 */

let acme: number;
let rival: number;
let acmeUser: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;

  acme = Number(a!.org_id);
  rival = Number(r!.org_id);
  acmeUser = Number(a!.user_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(rival, (tx) => tx`SELECT app_seed_default_pipeline(${rival})`);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("creating a pipeline", () => {
  it("comes with the same seven stages sign-up gives you", async () => {
    const { id } = await createPipeline(acme, acmeUser, "EMEA Enterprise");

    const board = await loadBoard(acme, id);
    expect(board!.pipelineName).toBe("EMEA Enterprise");
    expect(board!.stages.map((s) => s.name)).toEqual([
      "Discovery",
      "Qualified",
      "Demo",
      "Proposal",
      "Negotiation",
      "Closed Won",
      "Closed Lost",
    ]);
  });

  it("is listed after the default rather than in front of it", async () => {
    await createPipeline(acme, acmeUser, "EMEA Enterprise");
    await createPipeline(acme, acmeUser, "APAC Expansion");

    const pipelines = await listPipelines(acme);
    expect(pipelines.map((p) => p.name)).toEqual([
      "Sales Pipeline",
      "EMEA Enterprise",
      "APAC Expansion",
    ]);
    // A new board must not quietly become the one everything defaults to.
    expect(pipelines.filter((p) => p.isDefault).map((p) => p.name)).toEqual([
      "Sales Pipeline",
    ]);
  });

  it("refuses a blank name", async () => {
    await expect(createPipeline(acme, acmeUser, "   ")).rejects.toThrow(/needs a name/i);
  });

  it("will not let an organisation have two defaults", async () => {
    // The index, not the application, is what makes "the default pipeline" a
    // question with one answer.
    await expect(
      asOrg(acme, (tx) => tx`SELECT app_create_pipeline(${acme}, 'Second Default', true)`),
    ).rejects.toThrow(/pipelines_one_default_per_org|duplicate key/i);
  });
});

describe("asking for a particular board", () => {
  it("returns the default when none is named", async () => {
    await createPipeline(acme, acmeUser, "EMEA Enterprise");
    expect((await loadBoard(acme))!.pipelineName).toBe("Sales Pipeline");
  });

  it("returns nothing for another organisation's pipeline", async () => {
    const theirs = await createPipeline(rival, acmeUser, "Rival Only");

    /*
     * Null, not the asking tenant's default. Falling back would show somebody
     * a different board than the URL named and tell them nothing — and it
     * would confirm the id exists, which is the part worth withholding.
     */
    expect(await loadBoard(acme, theirs.id)).toBeNull();
  });

  it("returns nothing for a pipeline that does not exist", async () => {
    expect(await loadBoard(acme, 987654)).toBeNull();
  });

  it("counts only its own open deals in the sidebar summary", async () => {
    const emea = await createPipeline(acme, acmeUser, "EMEA Enterprise");
    const [stage] = await asOrg(
      acme,
      (tx) => tx<{ id: string }[]>`
        SELECT id FROM pipeline_stages
         WHERE pipeline_id = ${emea.id} AND outcome = 'open' ORDER BY position LIMIT 1`,
    );
    const [company] = await asOrg(
      acme,
      (tx) => tx<{ id: string }[]>`
        INSERT INTO companies (org_id, name) VALUES (${acme}, 'Customer') RETURNING id`,
    );

    await asOrg(
      acme,
      (tx) => tx`
        INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name, value_minor, probability)
        VALUES (${acme}, ${company!.id}, ${emea.id}, ${stage!.id}, 'A deal', 250000, 30)`,
    );

    const pipelines = await listPipelines(acme);
    const byName = Object.fromEntries(pipelines.map((p) => [p.name, p]));
    expect(byName["EMEA Enterprise"]!.deals).toBe(1);
    expect(byName["EMEA Enterprise"]!.valueMinor).toBe(250000);
    expect(byName["Sales Pipeline"]!.deals).toBe(0);
  });
});
