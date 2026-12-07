import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { CARDS_PER_STAGE, loadBoard, moveDeal } from "@/lib/db/deals";

/**
 * The pipeline board, and the rules that fire when a deal changes stage.
 *
 * These exercise `lib/db/deals.ts` itself rather than a copy of its SQL. A
 * test that re-implements the statement it is checking proves the test
 * author's understanding and nothing about the application — and the rules
 * here are the kind that look obviously right and are quietly wrong:
 *
 *   - a probability that follows the stage, except when a rep has set it;
 *   - a close timestamp set once, cleared on reopening, and not reset when
 *     the outcome is corrected;
 *   - a target stage that must belong to the deal's own pipeline, which
 *     row-level security cannot check because both pipelines are this
 *     tenant's.
 *
 * The module connects as `crm_app` through `withOrg`, so every one of these
 * runs under forced row-level security exactly as a request does.
 */

let acme: number;
let rival: number;
let acmeUser: number;
let acmeCompany: number;
let stages: { id: number; name: string; probability: number; outcome: string }[];

function stage(name: string) {
  const found = stages.find((s) => s.name === name);
  if (!found) throw new Error(`no stage named ${name}`);
  return found;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;

  acme = Number(a!.org_id);
  rival = Number(r!.org_id);
  acmeUser = Number(a!.user_id);

  // The same call the application makes, in its own transaction.
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(rival, (tx) => tx`SELECT app_seed_default_pipeline(${rival})`);

  const [company] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Acme Customer') RETURNING id`;
  acmeCompany = Number(company!.id);

  const rows = await migrator<
    { id: string; name: string; probability: number; outcome: string }[]
  >`
    SELECT s.id, s.name, s.probability, s.outcome
      FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${acme} ORDER BY s.position`;
  stages = rows.map((row) => ({ ...row, id: Number(row.id) }));
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

/** A deal in `stageName`, inheriting that stage's probability unless told otherwise. */
async function makeDeal(
  stageName: string,
  valueMinor: number,
  probability?: number,
  org = acme,
  companyId = acmeCompany,
) {
  const target =
    org === acme
      ? stage(stageName)
      : await migrator<{ id: string; probability: number }[]>`
          SELECT s.id, s.probability FROM pipeline_stages s
            JOIN pipelines p ON p.id = s.pipeline_id
           WHERE p.org_id = ${org} AND s.name = ${stageName}`.then((rows) => ({
          id: Number(rows[0]!.id),
          probability: rows[0]!.probability,
        }));

  const [row] = await migrator<{ id: string }[]>`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                       name, value_minor, probability)
    SELECT ${org}, ${companyId}, s.pipeline_id, s.id, NULL,
           ${`${stageName} deal`}, ${valueMinor},
           ${probability ?? target.probability}
      FROM pipeline_stages s WHERE s.id = ${target.id}
    RETURNING id`;
  return Number(row!.id);
}

describe("loading the board", () => {
  it("returns every stage in order, including the empty ones", async () => {
    const board = await loadBoard(acme);

    expect(board).not.toBeNull();
    expect(board!.stages.map((s) => s.name)).toEqual([
      "Discovery",
      "Qualified",
      "Demo",
      "Proposal",
      "Negotiation",
      "Closed Won",
      "Closed Lost",
    ]);
    // An empty column is a column, not a missing one.
    expect(board!.stages.every((s) => s.deals === 0)).toBe(true);
    expect(board!.deals).toEqual([]);
  });

  it("counts and sums the deals in each stage", async () => {
    await makeDeal("Discovery", 100_000); // 10%
    await makeDeal("Discovery", 300_000); // 10%
    await makeDeal("Proposal", 1_000_000); // 60%

    const board = await loadBoard(acme);
    const discovery = board!.stages.find((s) => s.name === "Discovery")!;
    const proposal = board!.stages.find((s) => s.name === "Proposal")!;

    expect(discovery.deals).toBe(2);
    expect(discovery.valueMinor).toBe(400_000);
    // Value-weighted: 10% of 400,000.
    expect(discovery.weightedMinor).toBe(40_000);

    expect(proposal.deals).toBe(1);
    expect(proposal.valueMinor).toBe(1_000_000);
    expect(proposal.weightedMinor).toBe(600_000);
  });

  it("weights by value rather than averaging the probabilities", async () => {
    // A big deal at 10% and a small one at 80%. The mean of the two
    // probabilities is 45%, which describes neither — the money decides.
    await makeDeal("Discovery", 10_000_000, 10);
    await makeDeal("Discovery", 100_000, 80);

    const board = await loadBoard(acme);
    const discovery = board!.stages.find((s) => s.name === "Discovery")!;

    expect(discovery.valueMinor).toBe(10_100_000);
    expect(discovery.weightedMinor).toBe(1_080_000);
    // 10.7% of the money, not 45%.
    expect(Math.round((discovery.weightedMinor / discovery.valueMinor) * 1000) / 10).toBe(10.7);
  });

  it("shows a tenant none of another tenant's deals", async () => {
    const rivalCompany = await migrator<{ id: string }[]>`
      INSERT INTO companies (org_id, name) VALUES (${rival}, 'Rival Customer')
      RETURNING id`.then((rows) => Number(rows[0]!.id));
    await makeDeal("Discovery", 9_999_999, undefined, rival, rivalCompany);
    await makeDeal("Discovery", 100_000);

    const board = await loadBoard(acme);

    expect(board!.deals).toHaveLength(1);
    expect(board!.deals[0]!.valueMinor).toBe(100_000);
    expect(board!.stages.find((s) => s.name === "Discovery")!.deals).toBe(1);
  });

  it("caps the cards in a column but not its totals", async () => {
    const extra = CARDS_PER_STAGE + 5;
    await migrator`
      INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name,
                         value_minor, probability)
      SELECT ${acme}, ${acmeCompany}, s.pipeline_id, s.id,
             'Deal ' || g, g * 1000, s.probability
        FROM pipeline_stages s, generate_series(1, ${extra}) AS g
       WHERE s.id = ${stage("Discovery").id}`;

    const board = await loadBoard(acme);
    const discovery = board!.stages.find((s) => s.name === "Discovery")!;

    // The header is the truth about the column.
    expect(discovery.deals).toBe(extra);
    expect(discovery.valueMinor).toBe(((extra * (extra + 1)) / 2) * 1000);
    // The cards are a bounded window on to it, biggest first.
    expect(board!.deals).toHaveLength(CARDS_PER_STAGE);
    expect(board!.deals[0]!.valueMinor).toBe(extra * 1000);
  });

  it("returns null when there is no pipeline at all", async () => {
    const [row] = await app<{ org_id: string }[]>`
      SELECT org_id FROM app_signup('Bare', 'bare', 'rep@bare.test', 'Bare')`;

    // Deliberately not seeded: "no pipeline" and "no deals" are different
    // states and the board renders them differently.
    expect(await loadBoard(Number(row!.org_id))).toBeNull();
  });
});

describe("moving a deal", () => {
  it("moves it and names both stages", async () => {
    const deal = await makeDeal("Discovery", 500_000);

    const result = await moveDeal(acme, acmeUser, deal, stage("Proposal").id);

    expect(result).toEqual({
      ok: true,
      dealName: "Discovery deal",
      from: "Discovery",
      to: "Proposal",
    });

    const board = await loadBoard(acme);
    expect(board!.deals[0]!.stageId).toBe(stage("Proposal").id);
  });

  it("lets an untouched probability follow the stage", async () => {
    const deal = await makeDeal("Discovery", 500_000); // 10%, the stage default

    await moveDeal(acme, acmeUser, deal, stage("Negotiation").id); // 80%

    const board = await loadBoard(acme);
    expect(board!.deals[0]!.probability).toBe(80);
  });

  it("keeps a probability a rep has set", async () => {
    // 35% is somebody's judgement about this deal. Moving the card is not a
    // reason to discard it, and silently overwriting it changes the forecast.
    const deal = await makeDeal("Discovery", 500_000, 35);

    await moveDeal(acme, acmeUser, deal, stage("Negotiation").id);

    const board = await loadBoard(acme);
    expect(board!.deals[0]!.probability).toBe(35);
  });

  it("closes the deal when it reaches a won stage", async () => {
    const deal = await makeDeal("Negotiation", 500_000);

    await moveDeal(acme, acmeUser, deal, stage("Closed Won").id);

    const board = await loadBoard(acme);
    expect(board!.deals[0]!.closedAt).toBeInstanceOf(Date);
  });

  it("reopens it when it moves back to an open stage", async () => {
    const deal = await makeDeal("Negotiation", 500_000);
    await moveDeal(acme, acmeUser, deal, stage("Closed Won").id);

    await moveDeal(acme, acmeUser, deal, stage("Proposal").id);

    const board = await loadBoard(acme);
    expect(board!.deals[0]!.closedAt).toBeNull();
  });

  it("keeps the original close time when only the outcome is corrected", async () => {
    const deal = await makeDeal("Negotiation", 500_000);
    await moveDeal(acme, acmeUser, deal, stage("Closed Won").id);

    const [before] = await migrator<{ closed_at: Date }[]>`
      SELECT closed_at FROM deals WHERE id = ${deal}`;

    // Won to lost: the deal closed once. A second timestamp would make it
    // look like it closed again today.
    await moveDeal(acme, acmeUser, deal, stage("Closed Lost").id);

    const [after] = await migrator<{ closed_at: Date }[]>`
      SELECT closed_at FROM deals WHERE id = ${deal}`;
    expect(after!.closed_at.getTime()).toBe(before!.closed_at.getTime());
  });

  it("refuses a stage from another pipeline", async () => {
    const deal = await makeDeal("Discovery", 500_000);

    // A second pipeline in the *same* organisation, so row-level security
    // permits the read and only the explicit check can refuse it.
    const [other] = await migrator<{ id: string }[]>`
      INSERT INTO pipelines (org_id, name) VALUES (${acme}, 'Partner Pipeline')
      RETURNING id`;
    const [otherStage] = await migrator<{ id: string }[]>`
      INSERT INTO pipeline_stages (org_id, pipeline_id, name, position, probability)
      VALUES (${acme}, ${other!.id}, 'Intro', 0, 5) RETURNING id`;

    const result = await moveDeal(acme, acmeUser, deal, Number(otherStage!.id));

    expect(result).toEqual({ ok: false, reason: "wrong-pipeline" });
    const board = await loadBoard(acme);
    expect(board!.deals[0]!.stageId).toBe(stage("Discovery").id);
  });

  it("cannot move another tenant's deal", async () => {
    const rivalCompany = await migrator<{ id: string }[]>`
      INSERT INTO companies (org_id, name) VALUES (${rival}, 'Rival Customer')
      RETURNING id`.then((rows) => Number(rows[0]!.id));
    const theirs = await makeDeal("Discovery", 500_000, undefined, rival, rivalCompany);

    // Acme's scope, their deal id. Under row-level security it does not
    // exist, which is the answer a forged request gets.
    const result = await moveDeal(acme, acmeUser, theirs, stage("Proposal").id);

    expect(result).toEqual({ ok: false, reason: "not-found" });
    const [row] = await migrator<{ stage_id: string }[]>`
      SELECT stage_id FROM deals WHERE id = ${theirs}`;
    expect(Number(row!.stage_id)).not.toBe(stage("Proposal").id);
  });

  it("reports a move to the stage it is already in rather than writing", async () => {
    const deal = await makeDeal("Discovery", 500_000);

    const result = await moveDeal(acme, acmeUser, deal, stage("Discovery").id);

    expect(result).toEqual({ ok: false, reason: "unchanged" });
    const logged = await asOrg(
      acme,
      (tx) => tx<{ n: number }[]>`SELECT count(*)::int AS n FROM activities`,
    );
    expect(logged[0]!.n).toBe(0);
  });

  it("logs the move where it cannot be edited afterwards", async () => {
    const deal = await makeDeal("Discovery", 500_000);

    await moveDeal(acme, acmeUser, deal, stage("Demo").id);

    const logged = await asOrg(
      acme,
      (tx) => tx<{ kind: string; subject: string; deal_id: string; user_id: string }[]>`
        SELECT kind, subject, deal_id, user_id FROM activities`,
    );
    expect(logged).toHaveLength(1);
    expect(logged[0]!.subject).toBe("Moved to Demo from Discovery");
    expect(Number(logged[0]!.deal_id)).toBe(deal);
    expect(Number(logged[0]!.user_id)).toBe(acmeUser);

    // Append-only by withheld privilege: the history of a deal cannot be
    // tidied up later.
    await expect(
      asOrg(acme, (tx) => tx`UPDATE activities SET subject = 'nothing happened'`),
    ).rejects.toThrow(/permission denied/i);
  });
});
