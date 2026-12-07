import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  archiveReport,
  getSavedReport,
  listSavedReports,
  reportOptions,
  runSavedReport,
  saveReport,
} from "@/lib/db/saved-reports";
import { DEFAULT_REPORT_FILTERS as base } from "@/lib/report-filters";

const auth = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock("@/lib/auth/context", () => ({ requireContext: auth.context }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
import {
  archiveReportAction,
  previewReportAction,
  saveReportAction,
} from "@/app/actions/saved-reports";

let org: number,
  actor: number,
  other: number,
  otherActor: number,
  pipeline: number,
  company: number;
let stages: Record<string, number>;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Reports', 'reports', 'reports@example.test', 'Owner')`;
  const [b] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Other', 'other', 'other@example.test', 'Other')`;
  org = Number(a!.org_id);
  actor = Number(a!.user_id);
  other = Number(b!.org_id);
  otherActor = Number(b!.user_id);
  await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
  await asOrg(other, (tx) => tx`SELECT app_seed_default_pipeline(${other})`);
  const rows = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string; pipeline_id: string; outcome: string }[]
      >`SELECT id, pipeline_id, outcome FROM pipeline_stages ORDER BY position DESC`,
  );
  stages = Object.fromEntries(rows.map((row) => [row.outcome, Number(row.id)]));
  pipeline = Number(rows[0]!.pipeline_id);
  const [c] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO companies (org_id, name) VALUES (${org}, 'Customer') RETURNING id`,
  );
  company = Number(c!.id);
  auth.context.mockResolvedValue({
    org: { id: org, role: "owner" },
    user: { id: actor },
  });
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

async function deal(
  name: string,
  outcome = "open",
  owner: number | null = actor,
  date: string | null = null,
  currency = "USD",
  minor = "12345",
) {
  await asOrg(
    org,
    (
      tx,
    ) => tx`INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id, name, expected_close, currency, value_minor)
    VALUES (${org}, ${company}, ${pipeline}, ${stages[outcome]}, ${owner}, ${name}, ${date}::date, ${currency}, ${minor}::bigint)`,
  );
}
async function saved() {
  const result = await saveReport(org, actor, "My report", base);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

describe("saved report definitions", () => {
  it("creates, reads, renames and soft archives without storing results", async () => {
    const id = await saved();
    expect(await listSavedReports(org)).toHaveLength(1);
    expect(await getSavedReport(org, id)).toMatchObject({
      id,
      name: "My report",
      filters: base,
      revision: 1,
    });
    expect(
      await saveReport(
        org,
        actor,
        "Renamed",
        { ...base, outcome: "won" },
        { id, revision: 1 },
      ),
    ).toMatchObject({ ok: true });
    expect(await getSavedReport(org, id)).toMatchObject({
      name: "Renamed",
      revision: 2,
    });
    expect(await archiveReport(org, actor, id, 2)).toEqual({ ok: true });
    expect(await getSavedReport(org, id)).toBeNull();
    expect(await listSavedReports(org)).toEqual([]);
    const [row] = await migrator<
      { deleted_at: Date; created_by: string; revision: number }[]
    >`SELECT * FROM saved_reports WHERE id = ${id}`;
    expect(row!.deleted_at).toBeInstanceOf(Date);
    expect(Number(row!.created_by)).toBe(actor);
    expect(row!.revision).toBe(3);
  });
  it("returns no unscoped rows and refuses DELETE under the application role", async () => {
    await saved();
    expect(await app`SELECT * FROM saved_reports`).toEqual([]);
    await expect(
      asOrg(org, (tx) => tx`DELETE FROM saved_reports`),
    ).rejects.toThrow(/permission denied/);
  });
  it("isolates list, get, edits, archives and writes from other tenants", async () => {
    const id = await saved();
    expect(await listSavedReports(other)).toEqual([]);
    expect(await getSavedReport(other, id)).toBeNull();
    expect(
      await saveReport(other, otherActor, "Stolen", base, { id, revision: 1 }),
    ).toMatchObject({ ok: false });
    expect(await archiveReport(other, otherActor, id, 1)).toMatchObject({
      ok: false,
    });
    await expect(
      asOrg(
        other,
        (
          tx,
        ) => tx`INSERT INTO saved_reports (org_id, name, filters, created_by, updated_by)
      VALUES (${org}, 'Foreign', '{}'::jsonb, ${otherActor}, ${otherActor})`,
      ),
    ).rejects.toThrow(/row-level security/);
    expect((await getSavedReport(org, id))!.name).toBe("My report");
  });
  it("refuses forged tenant references and foreign actors", async () => {
    const options = await reportOptions(other);
    expect(
      await saveReport(org, actor, "Foreign pipeline", {
        ...base,
        pipelineId: options.pipelines[0].id,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await saveReport(org, actor, "Foreign owner", {
        ...base,
        owner: otherActor,
      }),
    ).toMatchObject({ ok: false });
    expect(
      await saveReport(org, otherActor, "Foreign actor", base),
    ).toMatchObject({ ok: false });
    expect((await reportOptions(org)).members.map((m) => m.id)).toEqual([
      actor,
    ]);
  });
  it("allows one concurrent editor and detects stale archive attempts", async () => {
    const id = await saved();
    const results = await Promise.all([
      saveReport(org, actor, "First", base, { id, revision: 1 }),
      saveReport(org, actor, "Second", base, { id, revision: 1 }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect((await getSavedReport(org, id))!.revision).toBe(2);
    expect(await archiveReport(org, actor, id, 1)).toMatchObject({ ok: false });
  });
  it("allows workspace members to edit shared reports but rejects viewers", async () => {
    const id = await saved();
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${otherActor}, 'member')`;
    expect(
      await saveReport(org, otherActor, "Shared", base, { id, revision: 1 }),
    ).toMatchObject({ ok: true });
    await migrator`UPDATE memberships SET role = 'viewer' WHERE org_id = ${org} AND user_id = ${otherActor}`;
    expect(await saveReport(org, otherActor, "Refused", base)).toMatchObject({
      ok: false,
    });
    expect(await archiveReport(org, otherActor, id, 2)).toMatchObject({
      ok: false,
    });
  });
});

describe("live saved report results", () => {
  it("derives results on every run and keeps currencies separate", async () => {
    await deal("Open USD");
    await deal("Won EUR", "won", actor, null, "EUR", "20000");
    const filters = (await getSavedReport(org, await saved()))!.filters;
    const result = await runSavedReport(org, filters);
    expect(result.matched).toBe(2);
    expect(result.totals).toEqual([
      {
        currency: "EUR",
        count: 1,
        open: 0,
        won: 1,
        lost: 0,
        valueMinor: "20000",
      },
      {
        currency: "USD",
        count: 1,
        open: 1,
        won: 0,
        lost: 0,
        valueMinor: "12345",
      },
    ]);
    await deal("Later");
    expect((await runSavedReport(org, filters)).matched).toBe(3);
    expect((await runSavedReport(other, base)).matched).toBe(0);
  });
  it("combines pipeline, owner, outcome, currency and inclusive dates", async () => {
    await deal("Match", "won", actor, "2026-11-01");
    await deal("Unassigned", "won", null, "2026-11-01");
    await deal("Wrong outcome", "lost", actor, "2026-11-01");
    await deal("Wrong currency", "won", actor, "2026-11-01", "EUR");
    await deal("Before", "won", actor, "2026-10-31");
    await deal("No date", "won");
    const result = await runSavedReport(org, {
      ...base,
      pipelineId: pipeline,
      owner: actor,
      outcome: "won",
      currency: "USD",
      close: "range",
      from: "2026-11-01",
      to: "2026-11-01",
    });
    expect(result.deals.map((d) => d.name)).toEqual(["Match"]);
    expect(
      (await runSavedReport(org, { ...base, owner: "unassigned" })).deals.map(
        (d) => d.name,
      ),
    ).toEqual(["Unassigned"]);
    expect(
      (await runSavedReport(org, { ...base, close: "missing" })).deals.map(
        (d) => d.name,
      ),
    ).toEqual(["No date"]);
  });
  it("caps displayed rows while aggregating every match exactly", async () => {
    await asOrg(
      org,
      (
        tx,
      ) => tx`INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name, value_minor)
      SELECT ${org}, ${company}, ${pipeline}, ${stages.open}, 'Deal ' || i, 9007199254740991 FROM generate_series(1, 205) i`,
    );
    const result = await runSavedReport(org, base);
    expect(result.matched).toBe(205);
    expect(result.deals).toHaveLength(200);
    expect(result.totals[0].valueMinor).toBe(
      (BigInt("9007199254740991") * BigInt(205)).toString(),
    );
  });
  it("excludes archived deals, accounts, stages and pipelines", async () => {
    await deal("Archived deal");
    await asOrg(org, (tx) => tx`UPDATE deals SET deleted_at = now()`);
    expect((await runSavedReport(org, base)).matched).toBe(0);
    await deal("Active deal");
    await asOrg(org, (tx) => tx`UPDATE companies SET deleted_at = now()`);
    expect((await runSavedReport(org, base)).matched).toBe(0);
    await asOrg(org, (tx) => tx`UPDATE companies SET deleted_at = NULL`);
    await asOrg(org, (tx) => tx`UPDATE pipeline_stages SET deleted_at = now()`);
    expect((await runSavedReport(org, base)).matched).toBe(0);
    await asOrg(org, (tx) => tx`UPDATE pipeline_stages SET deleted_at = NULL`);
    await asOrg(org, (tx) => tx`UPDATE pipelines SET deleted_at = now()`);
    expect((await runSavedReport(org, base)).matched).toBe(0);
    expect(
      (await runSavedReport(org, { ...base, pipelineId: pipeline })).available,
    ).toBe(false);
  });
  it("does not widen filters when an owner leaves", async () => {
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${otherActor}, 'member')`;
    await deal("Their deal", "open", otherActor);
    expect(
      (await runSavedReport(org, { ...base, owner: otherActor })).matched,
    ).toBe(1);
    await migrator`UPDATE memberships SET deleted_at = now() WHERE org_id = ${org} AND user_id = ${otherActor}`;
    expect(await runSavedReport(org, { ...base, owner: otherActor })).toEqual({
      available: false,
      deals: [],
      totals: [],
      matched: 0,
    });
  });
});

describe("saved report actions", () => {
  it("rejects anonymous and viewer writes but permits viewer reads", async () => {
    auth.context.mockResolvedValue(null);
    expect(await saveReportAction("Name", base)).toMatchObject({ ok: false });
    expect(await previewReportAction(base)).toMatchObject({ ok: false });
    auth.context.mockResolvedValue({
      org: { id: org, role: "viewer" },
      user: { id: actor },
    });
    expect(await saveReportAction("Name", base)).toMatchObject({ ok: false });
    expect(await archiveReportAction(1, 1)).toMatchObject({ ok: false });
    expect(await previewReportAction(base)).toMatchObject({ ok: true });
  });
  it("checks malformed filters, names and revision inputs", async () => {
    expect(
      await saveReportAction("Name", { ...base, sql: "SELECT *" }),
    ).toMatchObject({ ok: false });
    expect(await saveReportAction(" ", base)).toMatchObject({ ok: false });
    expect(
      await saveReportAction("Name", base, { id: 1, revision: 1.5 }),
    ).toMatchObject({ ok: false });
    expect(await saveReportAction("Name", base, null as never)).toMatchObject({
      ok: false,
    });
    expect(await archiveReportAction(NaN, 1)).toMatchObject({ ok: false });
    expect(await previewReportAction(null)).toMatchObject({ ok: false });
  });
  it("supports valid create/edit/archive actions and read-only previews", async () => {
    const created = await saveReportAction("Name", base);
    if (!created.ok) throw new Error(created.error);
    expect(
      await saveReportAction("New name", base, { id: created.id, revision: 1 }),
    ).toMatchObject({ ok: true });
    // After the Premium trial the workspace is on Free, which has no saved
    // reports: previews and changes are refused with the plan, not deleted.
    await migrator`UPDATE organisations SET created_at = now() - interval '15 days' WHERE id = ${org}`;
    expect(await previewReportAction(base)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Standard plan"),
    });
    expect(await archiveReportAction(created.id, 2)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Standard plan"),
    });
    await migrator`UPDATE organisations SET created_at = now() WHERE id = ${org}`;
    expect(await archiveReportAction(created.id, 2)).toMatchObject({
      ok: true,
    });
  });
});
