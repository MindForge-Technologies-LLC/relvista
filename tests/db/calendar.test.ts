import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { calendarItems, monthGrid, parseMonth, shiftMonth } from "@/lib/db/calendar";

/**
 * The calendar shows rows where they already are: tasks by due date, open
 * deals by expected close, won deals by renewal. Closed deals never appear as
 * close dates, "mine" means assignee/owner, and nothing crosses workspaces.
 */

let acme: number, rep: number, rival: number;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);
  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival')`;
  rival = Number(r!.org_id);
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(rival, (tx) => tx`SELECT app_seed_default_pipeline(${rival})`);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("builds whole weeks starting on the workspace's first day", () => {
  const monday = monthGrid(2026, 11, 1);
  expect(monday[0]![0]).toBe("2026-10-26"); // 1 Nov 2026 is a Sunday
  expect(monday.every((w) => w.length === 7)).toBe(true);
  expect(monday.flat()).toContain("2026-11-30");
  const sunday = monthGrid(2026, 11, 0);
  expect(sunday[0]![0]).toBe("2026-11-01");
});

it("parses and shifts months, falling back to today's", () => {
  const today = new Date("2026-11-18T12:00:00Z");
  expect(parseMonth("2027-02", today)).toEqual({ year: 2027, month: 2 });
  expect(parseMonth("2027-13", today)).toEqual({ year: 2026, month: 11 });
  expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
  expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
});

it("lists tasks, open deal close dates and renewals in range, scoped to the workspace", async () => {
  const [company] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`;
  const stages = await migrator<{ id: string; outcome: string; pipeline_id: string }[]>`
    SELECT id, outcome, pipeline_id FROM pipeline_stages WHERE org_id = ${acme} ORDER BY position`;
  const open = stages.find((s) => s.outcome === "open")!;
  const won = stages.find((s) => s.outcome === "won")!;
  await migrator`INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id, name, value_minor, expected_close)
                 VALUES (${acme}, ${company!.id}, ${open.pipeline_id}, ${open.id}, ${rep}, 'Open deal', 1234500, '2026-11-20')`;
  await migrator`INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name, value_minor, expected_close, renewal_on, closed_at)
                 VALUES (${acme}, ${company!.id}, ${won.pipeline_id}, ${won.id}, 'Won deal', 500, '2026-11-21', '2026-11-25', now())`;
  await migrator`INSERT INTO tasks (org_id, title, due_on, assignee_id, created_by) VALUES (${acme}, 'Call back', '2026-11-19', ${rep}, ${rep})`;
  await migrator`INSERT INTO tasks (org_id, title, due_on, created_by) VALUES (${acme}, 'Out of range', '2027-01-05', ${rep})`;

  const items = await calendarItems(acme, "2026-11-01", "2026-11-30", ["task", "deal", "renewal"], null);
  expect(items.map((i) => [i.kind, i.day, i.title])).toEqual([
    ["task", "2026-11-19", "Call back"],
    ["deal", "2026-11-20", "Open deal"],
    ["renewal", "2026-11-25", "Renewal: Won deal"],
  ]);
  expect(items.find((i) => i.kind === "deal")!.detail).toBe("Northwind · $12,345");

  const mine = await calendarItems(acme, "2026-11-01", "2026-11-30", ["task", "deal", "renewal"], rep);
  expect(mine.map((i) => i.title)).toEqual(["Call back", "Open deal"]);

  expect(await calendarItems(rival, "2026-11-01", "2026-11-30", ["task", "deal", "renewal"], null)).toEqual([]);
});
