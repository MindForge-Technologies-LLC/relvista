import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { listActivities } from "@/lib/db/activities";
import { importDeals, previewDealImport } from "@/lib/db/import-deals";

const auth = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock("@/lib/auth/context", () => ({ requireContext: auth.context }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
import {
  importDealsAction,
  previewDealsImportAction,
} from "@/app/actions/import-deals";

let org: number, actor: number, otherOrg: number, pipeline: number;
let open: string, won: string;
const file = () =>
  `Name,Company,Stage,Value,Owner,Expected close\nExpansion,Acme,${open},0.29,owner@example.test,2026-12-31`;
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Workspace', 'workspace', 'owner@example.test', 'Owner')`;
  const [b] = await app<
    { org_id: string }[]
  >`SELECT * FROM app_signup('Other', 'other', 'other@example.test', 'Other')`;
  org = Number(a!.org_id);
  actor = Number(a!.user_id);
  otherOrg = Number(b!.org_id);
  await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
  await asOrg(
    otherOrg,
    (tx) => tx`SELECT app_seed_default_pipeline(${otherOrg})`,
  );
  await asOrg(
    org,
    (tx) => tx`INSERT INTO companies (org_id, name) VALUES (${org}, 'Acme')`,
  );
  const stages = await asOrg(
    org,
    (tx) =>
      tx<
        { pipeline_id: string; name: string; outcome: string }[]
      >`SELECT pipeline_id, name, outcome FROM pipeline_stages ORDER BY position`,
  );
  pipeline = Number(stages[0]!.pipeline_id);
  open = stages.find((stage) => stage.outcome === "open")!.name;
  won = stages.find((stage) => stage.outcome === "won")!.name;
  auth.context.mockResolvedValue({
    user: { id: actor },
    org: { id: org, role: "owner" },
  });
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("groups a real import batch without discarding per-deal activity", async () => {
  const csv = `Name,Company,Stage,Value\nFirst,Acme,${open},10\nSecond,Acme,${open},20`;
  expect(await importDeals(org, actor, csv, pipeline, true)).toMatchObject({
    ok: true,
    imported: 2,
  });
  const feed = await listActivities(org);
  expect(feed).toHaveLength(1);
  expect(feed[0].subject).toBe("Imported 2 deals");
  expect(feed[0].companyId).toBeNull();
  const rows = await asOrg(org, (tx) => tx`SELECT id FROM activities`);
  expect(rows).toHaveLength(2);
  expect(await listActivities(otherOrg)).toEqual([]);
});

describe("deal imports in tenant transactions", () => {
  it("writes exact values, links, actor history and one batch notification", async () => {
    expect(await importDealsAction(file(), pipeline, true)).toMatchObject({
      ok: true,
      imported: 1,
    });
    const rows = await asOrg(
      org,
      (tx) =>
        tx<
          {
            value_minor: string;
            owner_id: string;
            expected_close: Date;
            closed_at: Date | null;
            probability: number;
          }[]
        >`SELECT * FROM deals`,
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.value_minor)).toBe(29);
    expect(Number(rows[0]!.owner_id)).toBe(actor);
    expect(rows[0]!.closed_at).toBeNull();
    const activities = await asOrg(
      org,
      (tx) =>
        tx<{ user_id: string; subject: string }[]>`SELECT * FROM activities`,
    );
    expect(activities).toHaveLength(1);
    expect(Number(activities[0]!.user_id)).toBe(actor);
    expect(activities[0]!.subject).toBe("Imported Expansion");
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM notifications`),
    ).toHaveLength(1);
    // Creation is an activity, not a fabricated stage-change event.
    expect(await asOrg(org, (tx) => tx`SELECT id FROM deal_changes`)).toEqual(
      [],
    );
    expect(await asOrg(otherOrg, (tx) => tx`SELECT id FROM deals`)).toEqual([]);
  });
  it("preserves historical closed dates instead of stamping today", async () => {
    const csv = `Name,Company,Stage,Value,Closed date\nOld win,Acme,${won},1200.50,2024-02-29`;
    expect(await importDeals(org, actor, csv, pipeline, true)).toMatchObject({
      imported: 1,
    });
    const [row] = await asOrg(
      org,
      (tx) => tx<{ closed_at: Date }[]>`SELECT closed_at FROM deals`,
    );
    expect(row!.closed_at.toISOString()).toBe("2024-02-29T12:00:00.000Z");
  });
  it("rejects foreign-tenant pipelines, companies, and owners", async () => {
    const [foreign] = await asOrg(
      otherOrg,
      (tx) => tx<{ id: string }[]>`SELECT id FROM pipelines LIMIT 1`,
    );
    expect(
      (
        await previewDealImport(org, file(), Number(foreign!.id))
      ).rows[0].problems.join(),
    ).toContain("pipeline");
    await asOrg(
      otherOrg,
      (tx) =>
        tx`INSERT INTO companies (org_id, name) VALUES (${otherOrg}, 'Foreign')`,
    );
    const reading = await previewDealImport(
      org,
      file()
        .replace("Expansion,Acme", "Expansion,Foreign")
        .replace("owner@example.test", "other@example.test"),
      pipeline,
    );
    expect(reading.rows[0].problems.join()).toMatch(
      /Company not found.*Owner not found/,
    );
  });
  it("rechecks matches after preview and refuses archived references", async () => {
    expect(
      (await previewDealImport(org, file(), pipeline)).rows[0].problems,
    ).toEqual([]);
    await asOrg(org, (tx) => tx`UPDATE companies SET deleted_at = now()`);
    expect(await importDeals(org, actor, file(), pipeline, true)).toMatchObject(
      { ok: false },
    );
    expect(await asOrg(org, (tx) => tx`SELECT id FROM deals`)).toEqual([]);
  });
  it("serializes concurrent imports so duplicate skipping remains true", async () => {
    const results = await Promise.all([
      importDeals(org, actor, file(), pipeline, true),
      importDeals(org, actor, file(), pipeline, true),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await asOrg(org, (tx) => tx`SELECT id FROM deals`)).toHaveLength(1);
    expect(
      await importDeals(org, actor, file(), pipeline, false),
    ).toMatchObject({ imported: 1 });
    expect(await asOrg(org, (tx) => tx`SELECT id FROM deals`)).toHaveLength(2);
  });
  it("matches colleagues and refuses a removed owner on the next import", async () => {
    const [user] = await migrator<
      { id: string }[]
    >`INSERT INTO users (name, email) VALUES ('Colleague', 'colleague@example.test') RETURNING id`;
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${user!.id}, 'member')`;
    const csv = file().replace("owner@example.test", "colleague@example.test");
    expect(await importDeals(org, actor, csv, pipeline, true)).toMatchObject({
      imported: 1,
    });
    const [deal] = await asOrg(
      org,
      (tx) => tx<{ owner_id: string }[]>`SELECT owner_id FROM deals`,
    );
    expect(deal!.owner_id).toBe(user!.id);
    await migrator`UPDATE memberships SET deleted_at = now() WHERE user_id = ${user!.id}`;
    expect(await importDeals(org, actor, csv, pipeline, false)).toMatchObject({
      ok: false,
    });
  });
  it("refuses archived stages and pipelines even when the preview had matched", async () => {
    expect(
      (await previewDealImport(org, file(), pipeline)).rows[0].problems,
    ).toEqual([]);
    await asOrg(
      org,
      (tx) =>
        tx`UPDATE pipeline_stages SET deleted_at = now() WHERE name = ${open}`,
    );
    expect(await importDeals(org, actor, file(), pipeline, true)).toMatchObject(
      { ok: false },
    );
    await asOrg(org, (tx) => tx`UPDATE pipelines SET deleted_at = now()`);
    expect(
      (await previewDealImport(org, file(), pipeline)).rows[0].problems.join(),
    ).toContain("pipeline");
  });
  it("rolls back inserted deals when the activity write fails", async () => {
    // An invalid actor reaches the activity FK after the data-modifying CTE.
    await expect(
      importDeals(org, 99999999, file(), pipeline, true),
    ).rejects.toThrow();
    expect(await asOrg(org, (tx) => tx`SELECT id FROM deals`)).toEqual([]);
    expect(await asOrg(org, (tx) => tx`SELECT id FROM activities`)).toEqual([]);
    expect(await asOrg(org, (tx) => tx`SELECT id FROM notifications`)).toEqual(
      [],
    );
  });
  it("imports 500 rows in a batch with accurate skip counts", async () => {
    const csv = `Name,Company,Stage,Value\n${Array.from({ length: 498 }, (_, i) => `Deal ${i},Acme,${open},1.01`).join("\n")}\nDeal 0,Acme,${open},2\nBad,Acme,${open},oops`;
    expect(await importDeals(org, actor, csv, pipeline, true)).toEqual({
      ok: true,
      imported: 498,
      skippedDuplicates: 1,
      skippedProblems: 1,
    });
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM activities`),
    ).toHaveLength(498);
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM notifications`),
    ).toHaveLength(1);
  });
});

describe("import action boundary", () => {
  it("requires sign-in and a writable role even for direct calls", async () => {
    auth.context.mockResolvedValue(null);
    expect(await importDealsAction(file(), pipeline, true)).toMatchObject({
      ok: false,
      error: "You are not signed in.",
    });
    auth.context.mockResolvedValue({
      user: { id: actor },
      org: { id: org, role: "viewer" },
    });
    expect(await importDealsAction(file(), pipeline, true)).toMatchObject({
      ok: false,
      error: "Viewers cannot import deals.",
    });
    expect(await previewDealsImportAction(file(), pipeline)).toMatchObject({
      ok: false,
    });
  });
  it("bounds bytes and validates runtime types before reading CSV", async () => {
    expect(
      await importDealsAction("é".repeat(1100000), pipeline, true),
    ).toMatchObject({ ok: false, error: expect.stringContaining("2MB") });
    expect(
      await importDealsAction(null as never, pipeline, true),
    ).toMatchObject({ ok: false });
    expect(await importDealsAction(file(), NaN, true)).toMatchObject({
      ok: false,
    });
    expect(
      await importDealsAction(file(), pipeline, "false" as never),
    ).toMatchObject({ ok: false });
  });
  it("refuses preview and write when read-only (Free over its editor limit)", async () => {
    await migrator`UPDATE organisations SET created_at = now() - interval '15 days' WHERE id = ${org}`;
    for (const n of [1, 2, 3]) {
      const [u] = await migrator<{ id: string }[]>`INSERT INTO users (email, name) VALUES (${`over${n}@example.test`}, 'Over') RETURNING id`;
      await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${u!.id}, 'member')`;
    }
    expect(await previewDealsImportAction(file(), pipeline)).toMatchObject({
      ok: false,
      error: expect.stringContaining("read-only"),
    });
    expect(await importDealsAction(file(), pipeline, true)).toMatchObject({
      ok: false,
      error: expect.stringContaining("read-only"),
    });
  });
});
