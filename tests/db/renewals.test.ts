import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createDeal } from "@/lib/db/deals";
import { lifecycleDeal } from "@/lib/db/opportunities";
import { scheduleRenewalReminders, upcomingRenewals } from "@/lib/db/renewals";

/**
 * A renewal date becoming a task somebody owns.
 *
 * The sweep runs unattended from a scheduler, so the properties that matter
 * are the ones nobody is there to notice going wrong: it must not create the
 * same follow-up twice, it must not touch the deal it is reminding about (a
 * revision bump there would hand a stale-edit conflict to whoever had it
 * open), and one workspace's sweep must never act on another's pipeline.
 */

let acme: number;
let rep: number;
let rival: number;
let rivalRep: number;
let company: number;
let won: number;
let open: number;

const BASE = {
  revision: 1,
  name: "Annual platform licence",
  valueMinor: 2_400_000,
  probability: 100,
  expectedClose: null as string | null,
  ownerId: null as number | null,
};

async function day(offset: number) {
  const [row] = await migrator<{ day: string }[]>`
    SELECT to_char(current_date + ${offset}::int, 'YYYY-MM-DD') AS day`;
  return row!.day;
}

async function wonDeal(ownerId: number | null = rep) {
  const result = await createDeal(acme, rep, {
    ...BASE,
    ownerId,
    companyId: company,
    stageId: won,
  });
  if (!result.ok) throw new Error("create failed");
  return result.dealId;
}

async function revision(dealId: number) {
  const [row] = await migrator<{ revision: number }[]>`
    SELECT revision FROM deals WHERE id = ${dealId}`;
  return row!.revision;
}

async function setRenewal(dealId: number, on: string | null) {
  return lifecycleDeal(acme, rep, dealId, await revision(dealId), {
    kind: "renewal",
    renewalOn: on,
  });
}

async function renewalTasks(dealId: number) {
  return migrator<
    { title: string; due: string; assignee_id: string | null; priority: string }[]
  >`SELECT t.title, to_char(t.due_on, 'YYYY-MM-DD') AS due, t.assignee_id, t.priority
      FROM tasks t JOIN deal_renewal_reminders r ON r.task_id = t.id
     WHERE r.deal_id = ${dealId} ORDER BY t.id`;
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
  const stages = await migrator<{ id: string; outcome: string }[]>`
    SELECT s.id, s.outcome FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${acme} ORDER BY s.position`;
  won = Number(stages.find((s) => s.outcome === "won")!.id);
  open = Number(stages.find((s) => s.outcome === "open")!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("stores a renewal date on a won deal and says so in its history", async () => {
  const id = await wonDeal();
  const on = await day(90);

  expect((await setRenewal(id, on)).ok).toBe(true);

  const [row] = await migrator<{ renewal: string | null }[]>`
    SELECT to_char(renewal_on, 'YYYY-MM-DD') AS renewal FROM deals WHERE id = ${id}`;
  expect(row!.renewal).toBe(on);
  const log = await migrator<{ subject: string }[]>`
    SELECT subject FROM activities WHERE deal_id = ${id} ORDER BY id DESC LIMIT 1`;
  expect(log[0]!.subject).toBe(`Renewal date set to ${on}`);
});

it("refuses a renewal date on a deal that has not been won", async () => {
  const result = await createDeal(acme, rep, {
    ...BASE,
    companyId: company,
    stageId: open,
  });
  if (!result.ok) throw new Error("create failed");

  const refused = await setRenewal(result.dealId, await day(30));
  expect(refused.ok).toBe(false);
});

it("creates one follow-up for the owner, early enough to act on", async () => {
  const id = await wonDeal();
  await setRenewal(id, await day(20));

  expect(await scheduleRenewalReminders(acme)).toBe(1);

  const tasks = await renewalTasks(id);
  expect(tasks).toHaveLength(1);
  expect(Number(tasks[0]!.assignee_id)).toBe(rep);
  expect(tasks[0]!.priority).toBe("high");
  // Fourteen days before the renewal, not on it: a reminder on the day the
  // contract lapses is a notification, not a follow-up.
  expect(tasks[0]!.due).toBe(await day(6));
  expect(tasks[0]!.title).toContain(BASE.name);
});

it("does nothing the second time", async () => {
  const id = await wonDeal();
  await setRenewal(id, await day(20));

  await scheduleRenewalReminders(acme);
  expect(await scheduleRenewalReminders(acme)).toBe(0);
  expect(await renewalTasks(id)).toHaveLength(1);
});

it("leaves the deal's revision alone", async () => {
  const id = await wonDeal();
  await setRenewal(id, await day(20));
  const before = await revision(id);

  await scheduleRenewalReminders(acme);

  // The sweep reminds about the deal; it does not edit it. Bumping this would
  // refuse the next save from whoever had the deal open.
  expect(await revision(id)).toBe(before);
});

it("waits until the renewal is within thirty days", async () => {
  const id = await wonDeal();
  await setRenewal(id, await day(120));

  expect(await scheduleRenewalReminders(acme)).toBe(0);
  expect(await renewalTasks(id)).toHaveLength(0);
});

it("reminds again when the renewal date is moved", async () => {
  const id = await wonDeal();
  await setRenewal(id, await day(10));
  await scheduleRenewalReminders(acme);

  await setRenewal(id, await day(25));
  expect(await scheduleRenewalReminders(acme)).toBe(1);
  // One per date the deal has actually had, and no more.
  expect(await renewalTasks(id)).toHaveLength(2);
});

it("still raises a renewal nobody owns, addressed to the workspace", async () => {
  const id = await wonDeal(null);
  await setRenewal(id, await day(5));

  expect(await scheduleRenewalReminders(acme)).toBe(1);
  const tasks = await renewalTasks(id);
  expect(tasks[0]!.assignee_id).toBeNull();
  // Due today rather than nine days ago: the lead time has already passed.
  expect(tasks[0]!.due).toBe(await day(0));
  const told = await migrator<{ user_id: string | null }[]>`
    SELECT user_id FROM notifications WHERE deal_id = ${id} AND kind = 'alert'`;
  expect(told).toHaveLength(1);
  expect(told[0]!.user_id).toBeNull();
});

it("never acts on another workspace's renewals", async () => {
  const [theirs] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${rival}, 'Their customer') RETURNING id`;
  const [stage] = await migrator<{ id: string }[]>`
    SELECT s.id FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${rival} AND s.outcome = 'won' LIMIT 1`;
  const made = await createDeal(rival, rivalRep, {
    ...BASE,
    companyId: Number(theirs!.id),
    stageId: Number(stage!.id),
  });
  if (!made.ok) throw new Error("create failed");
  await migrator`UPDATE deals SET renewal_on = current_date + 5 WHERE id = ${made.dealId}`;

  // Acme's sweep finds nothing: the rival's renewal is not Acme's to see.
  expect(await scheduleRenewalReminders(acme)).toBe(0);
  expect(await upcomingRenewals(acme)).toHaveLength(0);
  expect(await scheduleRenewalReminders(rival)).toBe(1);
});

it("lists what is renewing soon, soonest first, and flags what has lapsed", async () => {
  const soon = await wonDeal();
  await setRenewal(soon, await day(15));
  const lapsed = await wonDeal();
  await setRenewal(lapsed, await day(-3));
  const far = await wonDeal();
  await setRenewal(far, await day(200));

  const list = await upcomingRenewals(acme);
  expect(list.map((r) => r.id)).toEqual([lapsed, soon]);
  expect(list[0]!.overdue).toBe(true);
  expect(list[1]!.overdue).toBe(false);
});
