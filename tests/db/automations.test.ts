import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  changeAutomation,
  cleanAutomation,
  createAutomation,
  fill,
  listAutomations,
  matches,
  runAutomations,
} from "@/lib/db/automations";

/**
 * Automations (migration 0057). They run unattended, so the properties that
 * matter are the ones nobody is watching: an event acts at most once, a new
 * rule does not replay history, the right person gets the task, a rule with
 * nobody to send to says so, and one workspace's rules never see another's
 * events.
 */

let acme: number, owner: number, rep: number, rival: number;
let company: string, pipeline: string, proposal: string, first: string;

const BASE = {
  recipient: "record_owner",
  recipientUserId: null,
  taskTitle: "Follow up on {{name}}",
  taskDueDays: 2,
  message: "{{name}} needs you",
};

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Owner')`;
  acme = Number(a!.org_id);
  owner = Number(a!.user_id);
  const [u] = await migrator<{ id: string }[]>`INSERT INTO users (email, name) VALUES ('rep@acme.test', 'Rep') RETURNING id`;
  rep = Number(u!.id);
  await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${rep}, 'member')`;
  const [r] = await app<{ org_id: string }[]>`SELECT org_id FROM app_signup('Rival', 'rival', 'owner@rival.test', 'Rival')`;
  rival = Number(r!.org_id);
  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(rival, (tx) => tx`SELECT app_seed_default_pipeline(${rival})`);
  const stages = await migrator<{ id: string; pipeline_id: string }[]>`
    SELECT id, pipeline_id FROM pipeline_stages WHERE org_id = ${acme} AND outcome = 'open' ORDER BY position`;
  first = stages[0]!.id;
  proposal = stages[1]!.id;
  pipeline = stages[0]!.pipeline_id;
  const [c] = await migrator<{ id: string }[]>`INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`;
  company = c!.id;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

async function deal(name = "Big deal", ownerId: number | null = rep) {
  const [d] = await migrator<{ id: string }[]>`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id, name)
    VALUES (${acme}, ${company}, ${pipeline}, ${first}, ${ownerId}, ${name}) RETURNING id`;
  return d!.id;
}

async function tasks() {
  return migrator<{ title: string; assignee_id: string | null; deal_id: string | null; days: number }[]>`
    SELECT title, assignee_id, deal_id, (due_on - current_date)::int AS days FROM tasks WHERE org_id = ${acme} ORDER BY id`;
}

describe("rules", () => {
  it("validates input", () => {
    expect(cleanAutomation({ ...BASE, name: "x", triggerType: "deal_stage_entered", triggerStageId: null, actionType: "create_task" }))
      .toBe("Choose the stage.");
    expect(typeof cleanAutomation({ ...BASE, name: "x", triggerType: "nope", triggerStageId: null, actionType: "create_task" })).toBe("string");
  });

  it("matches stage entry, creation and completion events", () => {
    const stage = { triggerType: "deal_stage_entered" as const, triggerStageId: 5 };
    expect(matches(stage, { operation: "updated", before_data: { stage_id: 4 }, after_data: { stage_id: 5 } })).toBe(true);
    expect(matches(stage, { operation: "updated", before_data: { stage_id: 5 }, after_data: { stage_id: 5 } })).toBe(false);
    expect(matches(stage, { operation: "created", before_data: null, after_data: { stage_id: 5 } })).toBe(true);
    const done = { triggerType: "task_completed" as const, triggerStageId: null };
    expect(matches(done, { operation: "updated", before_data: { completed_at: null }, after_data: { completed_at: "2026-11-18" } })).toBe(true);
    expect(fill("Call {{ name }}", "Ada")).toBe("Call Ada");
  });

  it("only owners and admins manage them", async () => {
    const r = await createAutomation(acme, rep, "member", { ...BASE, name: "x", triggerType: "deal_created", triggerStageId: null, actionType: "notify" });
    expect(r.ok).toBe(false);
  });
});

describe("running", () => {
  it("creates one task for the deal owner when a deal enters the stage, once", async () => {
    const id = await deal();
    const rule = await createAutomation(acme, owner, "owner", {
      ...BASE, name: "Proposal follow-up", triggerType: "deal_stage_entered", triggerStageId: Number(proposal), actionType: "create_task",
    });
    if (!rule.ok) throw new Error(rule.error);
    await migrator`UPDATE deals SET stage_id = ${proposal} WHERE id = ${id}`;
    expect(await runAutomations(acme)).toBe(1);
    expect(await runAutomations(acme)).toBe(0);
    expect(await tasks()).toEqual([{ title: "Follow up on Big deal", assignee_id: String(rep), deal_id: id, days: 2 }]);
    const [listed] = await listAutomations(acme);
    expect(listed!.runs).toBe(1);
  });

  it("does not replay events from before the rule existed", async () => {
    const id = await deal();
    await migrator`UPDATE deals SET stage_id = ${proposal} WHERE id = ${id}`;
    await createAutomation(acme, owner, "owner", {
      ...BASE, name: "Late", triggerType: "deal_stage_entered", triggerStageId: Number(proposal), actionType: "create_task",
    });
    expect(await runAutomations(acme)).toBe(0);
  });

  it("records a skip when there is nobody to notify, and notifies when there is", async () => {
    await createAutomation(acme, owner, "owner", { ...BASE, name: "New deal", triggerType: "deal_created", triggerStageId: null, actionType: "notify" });
    await deal("Unowned", null);
    await deal("Owned", rep);
    expect(await runAutomations(acme)).toBe(1);
    const notes = await migrator<{ user_id: string; message: string }[]>`
      SELECT user_id, message FROM notifications WHERE org_id = ${acme} AND message LIKE '%needs you'`;
    expect(notes).toEqual([{ user_id: String(rep), message: "Owned needs you" }]);
    const runs = await migrator<{ outcome: string }[]>`SELECT outcome FROM automation_runs ORDER BY id`;
    expect(runs.map((r) => r.outcome)).toEqual(["skipped", "done"]);
  });

  it("does nothing while switched off, and does not catch up when switched back on", async () => {
    const rule = await createAutomation(acme, owner, "owner", { ...BASE, name: "x", triggerType: "deal_created", triggerStageId: null, actionType: "create_task" });
    if (!rule.ok) throw new Error(rule.error);
    await changeAutomation(acme, owner, "owner", rule.id, 1, "disable");
    await deal("While off");
    expect(await runAutomations(acme)).toBe(0);
    await changeAutomation(acme, owner, "owner", rule.id, 2, "enable");
    expect(await runAutomations(acme)).toBe(0);
    await deal("After on");
    expect(await runAutomations(acme)).toBe(1);
  });

  it("never sees another workspace's events", async () => {
    await createAutomation(acme, owner, "owner", { ...BASE, name: "x", triggerType: "company_created", triggerStageId: null, actionType: "create_task" });
    await migrator`INSERT INTO companies (org_id, name) VALUES (${rival}, 'Theirs')`;
    expect(await runAutomations(acme)).toBe(0);
    expect(await runAutomations(rival)).toBe(0);
  });
});
