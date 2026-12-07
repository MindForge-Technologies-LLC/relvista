import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { listNotifications, markNotificationsRead } from "@/lib/db/notifications";
import { createCompany } from "@/lib/db/companies";
import { listOpenStages } from "@/lib/db/org";
import { moveDeal, loadBoard } from "@/lib/db/deals";

/**
 * The bell.
 *
 * The interesting behaviour is not the list — it is that one event is read by
 * many people independently. Marking a team-wide notification read must not
 * clear it for a colleague, which is the bug a `read_at` column on the
 * notification would have guaranteed.
 */

let acme: number;
let owner: number;
let colleague: number;
let stageId: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  owner = Number(a!.user_id);

  const [second] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('second@acme.test', 'Second Rep') RETURNING id`;
  colleague = Number(second!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${colleague}, 'member')`;

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  stageId = (await listOpenStages(acme))[0]!.id;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("notifications come from events", () => {
  it("announces a new company to the organisation", async () => {
    await createCompany(acme, owner, {
      name: "Northwind",
      segment: null,
      ownerId: null,
      logoUrl: null,
      pipelineValueMinor: 0,
      openDeals: 0,
      winProbability: 0,
      stageId: null,
      dealLabel: "New Logo",
      interactionDate: null,
      interactionLabel: null,
    });

    const [notification] = await listNotifications(acme, owner);
    expect(notification!.message).toBe("added Northwind");
    expect(notification!.companyName).toBe("Northwind");
    expect(notification!.actorName).toBe("Acme Rep");
    expect(notification!.unread).toBe(true);
  });

  it("announces a deal closing, and stays quiet about ordinary moves", async () => {
    await createCompany(acme, owner, {
      name: "Northwind",
      segment: null,
      ownerId: null,
      logoUrl: null,
      pipelineValueMinor: 500_00,
      openDeals: 1,
      winProbability: 50,
      stageId,
      dealLabel: "New Logo",
      interactionDate: null,
      interactionLabel: null,
    });

    const board = (await loadBoard(acme))!;
    const dealId = board.deals[0]!.id;
    const qualified = board.stages.find((s) => s.name === "Qualified")!;
    const won = board.stages.find((s) => s.outcome === "won")!;

    // An ordinary stage change. Announcing every one of these would make the
    // bell useless within a day.
    await moveDeal(acme, owner, dealId, qualified.id);
    expect((await listNotifications(acme, owner)).map((n) => n.message)).toEqual([
      "added Northwind",
    ]);

    await moveDeal(acme, owner, dealId, won.id);
    expect((await listNotifications(acme, owner))[0]!.message).toMatch(/^won /);
  });

  it("writes nothing when the move it describes is refused", async () => {
    await createCompany(acme, owner, {
      name: "Northwind",
      segment: null,
      ownerId: null,
      logoUrl: null,
      pipelineValueMinor: 500_00,
      openDeals: 1,
      winProbability: 50,
      stageId,
      dealLabel: "New Logo",
      interactionDate: null,
      interactionLabel: null,
    });

    const before = (await listNotifications(acme, owner)).length;
    // A stage from a different pipeline: refused, so nothing is announced.
    const [other] = await asOrg(
      acme,
      (tx) => tx<{ id: string }[]>`
        SELECT app_create_pipeline(${acme}, 'Other', false) AS id`,
    );
    const [otherStage] = await asOrg(
      acme,
      (tx) => tx<{ id: string }[]>`
        SELECT id FROM pipeline_stages WHERE pipeline_id = ${other!.id}
         AND outcome = 'won' LIMIT 1`,
    );

    const board = (await loadBoard(acme))!;
    const result = await moveDeal(acme, owner, board.deals[0]!.id, Number(otherStage!.id));

    expect(result).toEqual({ ok: false, reason: "wrong-pipeline" });
    expect(await listNotifications(acme, owner)).toHaveLength(before);
  });
});

describe("read state belongs to a person", () => {
  beforeEach(async () => {
    await createCompany(acme, owner, {
      name: "Northwind",
      segment: null,
      ownerId: null,
      logoUrl: null,
      pipelineValueMinor: 0,
      openDeals: 0,
      winProbability: 0,
      stageId: null,
      dealLabel: "New Logo",
      interactionDate: null,
      interactionLabel: null,
    });
  });

  it("does not clear a colleague's bell", async () => {
    const [notification] = await listNotifications(acme, owner);
    await markNotificationsRead(acme, owner, [notification!.id]);

    expect((await listNotifications(acme, owner))[0]!.unread).toBe(false);
    // The same event, still waiting for the other person.
    expect((await listNotifications(acme, colleague))[0]!.unread).toBe(true);
  });

  it("is idempotent, because reading twice is not an error", async () => {
    const [notification] = await listNotifications(acme, owner);

    await markNotificationsRead(acme, owner, [notification!.id]);
    // `notification_reads` has no UPDATE grant, so a second mark has to be a
    // no-op rather than a conflict.
    await expect(
      markNotificationsRead(acme, owner, [notification!.id]),
    ).resolves.toEqual({ marked: 0 });
  });

  it("marks everything visible when given no ids", async () => {
    await markNotificationsRead(acme, owner);
    expect((await listNotifications(acme, owner)).every((n) => !n.unread)).toBe(true);
    expect((await listNotifications(acme, colleague)).every((n) => n.unread)).toBe(true);
  });

  it("cannot be marked read on another organisation's behalf", async () => {
    const [r] = await app<{ org_id: string }[]>`
      SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
    const rival = Number(r!.org_id);
    const [mine] = await listNotifications(acme, owner);

    // Scoped to the rival, Acme's notification does not exist, so there is
    // nothing to insert a read for.
    await expect(
      markNotificationsRead(rival, owner, [mine!.id]),
    ).resolves.toEqual({ marked: 0 });
    expect((await listNotifications(acme, owner))[0]!.unread).toBe(true);
  });

  it("shows a tenant none of another tenant's notifications", async () => {
    const [r] = await app<{ org_id: string; user_id: string }[]>`
      SELECT org_id, user_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
    expect(await listNotifications(Number(r!.org_id), Number(r!.user_id))).toEqual([]);
    expect(await listNotifications(acme, owner)).toHaveLength(1);
  });
});
