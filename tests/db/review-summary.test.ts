import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createDeal } from "@/lib/db/deals";
import { reviewSummary } from "@/lib/db/opportunities";

/**
 * The numbers the weekly review opens with.
 *
 * They are all derived, so the thing to test is not arithmetic but
 * *membership*: which deals each heading claims. The interesting cases are the
 * ones a plausible query gets wrong — a won deal counted as overdue, a
 * completed task counted as the next action, an archived deal still in the
 * total, another workspace's pipeline leaking into this one's meeting.
 */

let acme: number;
let rep: number;
let rival: number;
let rivalRep: number;
let company: number;
let stages: { id: number; outcome: string }[];

const BASE = {
  revision: 1,
  name: "Deal",
  valueMinor: 1_000_000,
  probability: 40,
  expectedClose: null as string | null,
  ownerId: null as number | null,
};

async function deal(name: string, expectedClose: string | null, stageId?: number) {
  const result = await createDeal(acme, rep, {
    ...BASE,
    name,
    expectedClose,
    companyId: company,
    stageId: stageId ?? stages.find((s) => s.outcome === "open")!.id,
  });
  if (!result.ok) throw new Error("create failed");
  return result.dealId;
}

async function task(dealId: number, dueOffsetDays: number, completed = false) {
  // The harness's template binds values and does not nest fragments, so the
  // "completed" variant is a CASE on a bound boolean rather than spliced SQL.
  await migrator`
    INSERT INTO tasks (org_id, deal_id, company_id, title, due_on, assignee_id, created_by, completed_at, completed_by, status)
    VALUES (${acme}, ${dealId}, ${company}, 'Follow up', current_date + ${dueOffsetDays}::int,
            ${rep}, ${rep},
            CASE WHEN ${completed}::boolean THEN now() END,
            CASE WHEN ${completed}::boolean THEN ${rep}::bigint END,
            CASE WHEN ${completed}::boolean THEN 'done' ELSE 'todo' END)`;
}

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);
  const [r] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  rival = Number(r!.org_id);
  rivalRep = Number(r!.user_id);
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(rival, (tx) => tx`SELECT app_seed_default_pipeline(${rival})`);

  const [mine] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`;
  company = Number(mine!.id);

  const rows = await migrator<{ id: string; outcome: string }[]>`
    SELECT s.id, s.outcome FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${acme} ORDER BY s.position`;
  stages = rows.map((row) => ({ id: Number(row.id), outcome: row.outcome }));
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("is all zeroes for a workspace with no deals", async () => {
  expect(await reviewSummary(acme)).toEqual({
    open: 0,
    overdueClose: 0,
    noCloseDate: 0,
    slipped: 0,
    noNextAction: 0,
    overdueAction: 0,
    actionsCompleted: 0,
    actionsDue: 0,
    stageMoves: 0,
  });
});

it("counts each open deal under every reason it should be raised", async () => {
  const late = await deal("Past its date", "2020-01-01");
  const undated = await deal("No date", null);
  const healthy = await deal("On track", "2099-01-01");

  // The healthy one has a next action due in the future; the late one has an
  // overdue one; the undated one has none at all.
  await task(healthy, 5);
  await task(late, -3);

  const summary = await reviewSummary(acme);
  expect(summary.open).toBe(3);
  expect(summary.overdueClose).toBe(1);
  expect(summary.noCloseDate).toBe(1);
  expect(summary.noNextAction).toBe(1);
  expect(summary.overdueAction).toBe(1);
  // The headings overlap by design, so they need not sum to the total.
  expect(undated).toBeGreaterThan(0);
});

it("does not let a finished task stand in for a next action", async () => {
  const id = await deal("Followed up once", "2099-01-01");
  await task(id, -2, true);

  const summary = await reviewSummary(acme);
  // The only task is done, so the deal has no next action — and the done one
  // is last week's follow-through, not this week's plan.
  expect(summary.noNextAction).toBe(1);
  expect(summary.overdueAction).toBe(0);
  expect(summary.actionsCompleted).toBe(1);
  expect(summary.actionsDue).toBe(1);
});

it("counts a postponed close date once per deal, however often it moved", async () => {
  const id = await deal("Keeps slipping", "2099-01-01");
  await migrator`UPDATE deals SET expected_close = '2099-02-01' WHERE id = ${id}`;
  await migrator`UPDATE deals SET expected_close = '2099-03-01' WHERE id = ${id}`;
  // Pulled in, not pushed out: not a slip.
  const other = await deal("Pulled forward", "2099-06-01");
  await migrator`UPDATE deals SET expected_close = '2099-05-01' WHERE id = ${other}`;

  expect((await reviewSummary(acme)).slipped).toBe(1);
});

it("leaves closed and archived deals out of every heading", async () => {
  const won = stages.find((s) => s.outcome === "won")!.id;
  await deal("Already won", "2020-01-01", won);
  const archived = await deal("Archived", null);
  await migrator`UPDATE deals SET deleted_at = now() WHERE id = ${archived}`;

  const summary = await reviewSummary(acme);
  // A won deal with an old close date is history, not an overdue forecast.
  expect(summary.open).toBe(0);
  expect(summary.overdueClose).toBe(0);
  expect(summary.noCloseDate).toBe(0);
  expect(summary.noNextAction).toBe(0);
});

it("notices a deal that moved stage this week", async () => {
  const id = await deal("Advancing", "2099-01-01");
  const next = stages.filter((s) => s.outcome === "open")[1]!.id;
  await migrator`UPDATE deals SET stage_id = ${next} WHERE id = ${id}`;

  expect((await reviewSummary(acme)).stageMoves).toBe(1);
});

it("cannot see another workspace's pipeline", async () => {
  const [theirs] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${rival}, 'Their customer') RETURNING id`;
  const [stage] = await migrator<{ id: string }[]>`
    SELECT s.id FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${rival} AND s.outcome = 'open' ORDER BY s.position LIMIT 1`;
  const made = await createDeal(rival, rivalRep, {
    ...BASE,
    name: "Theirs",
    expectedClose: "2020-01-01",
    companyId: Number(theirs!.id),
    stageId: Number(stage!.id),
  });
  expect(made.ok).toBe(true);

  // The rival has an overdue, undated-next-action deal; this workspace has none.
  expect((await reviewSummary(acme)).open).toBe(0);
  expect((await reviewSummary(rival)).open).toBe(1);
});
