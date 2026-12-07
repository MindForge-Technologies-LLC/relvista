import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll, type Sql } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  createTask,
  listCompanyTasks,
  removeTask,
  setTaskDone,
} from "@/lib/db/tasks";

/**
 * Tasks on an account.
 *
 * The things worth proving are the ones a careless implementation gets
 * wrong: completing twice must not move the timestamp or log the work
 * twice, reopening must not log anything at all, a task must not be
 * attachable to another tenant's company, and removal must leave the row
 * behind rather than deleting it.
 */

let acme: number;
let rep: number;
let boss: number;
let other: number;
let otherRep: number;

async function company(tx: Sql, orgId: number, name: string) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${orgId}, ${name}) RETURNING id`;
  return Number(row!.id);
}

async function activities(companyId: number) {
  return migrator<{ kind: string; subject: string }[]>`
    SELECT kind, subject FROM activities
     WHERE company_id = ${companyId} ORDER BY id`;
}

async function notifications() {
  return migrator<{ user_id: string | null; message: string }[]>`
    SELECT user_id, message FROM notifications ORDER BY id`;
}

async function stored(taskId: number) {
  const [row] = await migrator<
    { completed_at: Date | null; completed_by: string | null; deleted_at: Date | null }[]
  >`SELECT completed_at, completed_by, deleted_at FROM tasks WHERE id = ${taskId}`;
  return row!;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);

  const [b] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);
  otherRep = Number(b!.user_id);

  const [second] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('boss@acme.test', 'Acme Boss') RETURNING id`;
  boss = Number(second!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${boss}, 'admin')`;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("createTask", () => {
  it("adds a task to an account", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));

    const result = await createTask(acme, rep, {
      companyId: id,
      title: "Send the security questionnaire",
      dueOn: "2027-01-15",
      assigneeId: null,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.task.title).toBe("Send the security questionnaire");
    expect(result.task.dueOn).toBe("2027-01-15");
    expect(result.task.completedAt).toBeNull();
  });

  it("gives back the due date it was given, in any timezone", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));

    // A `date` arrives from pg as a Date at local midnight. Converting that
    // through toISOString() moved the day backwards everywhere east of UTC,
    // so a task due Thursday read as Wednesday.
    for (const due of ["2027-01-01", "2027-01-15", "2027-12-31"]) {
      const made = await createTask(acme, rep, {
        companyId: id,
        title: `due ${due}`,
        dueOn: due,
        assigneeId: null,
      });
      if (!made.ok) throw new Error("setup");
      expect(made.task.dueOn).toBe(due);
    }

    const listed = await listCompanyTasks(acme, id);
    expect(listed.map((t) => t.dueOn)).toEqual([
      "2027-01-01",
      "2027-01-15",
      "2027-12-31",
    ]);
  });

  it("tells the assignee, and not the author", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));

    await createTask(acme, rep, {
      companyId: id,
      title: "Chase procurement",
      dueOn: null,
      assigneeId: boss,
    });
    await createTask(acme, rep, {
      companyId: id,
      title: "My own job",
      dueOn: null,
      assigneeId: rep,
    });

    const rows = await notifications();
    // One notification: being given work is news, giving it to yourself is not.
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.user_id)).toBe(boss);
    expect(rows[0]!.message).toContain("Chase procurement");
  });

  it("cannot hang a task off another tenant's company", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));

    const result = await createTask(acme, rep, {
      companyId: theirs,
      title: "Snoop",
      dueOn: null,
      assigneeId: null,
    });

    // The foreign key would have accepted it; the visibility check does not.
    expect(result).toEqual({ ok: false, reason: "not-found" });
    expect(await listCompanyTasks(other, theirs)).toEqual([]);
  });

  it("refuses an empty title at the column", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));

    await expect(
      createTask(acme, rep, { companyId: id, title: "   ", dueOn: null, assigneeId: null }),
    ).rejects.toThrow(/tasks_title_present/);
  });
});

describe("listCompanyTasks", () => {
  it("puts open tasks first, soonest due first, undated last", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    const mk = (title: string, dueOn: string | null) =>
      createTask(acme, rep, { companyId: id, title, dueOn, assigneeId: null });

    await mk("no date", null);
    await mk("later", "2027-03-01");
    await mk("sooner", "2027-01-01");
    const done = await mk("finished", "2026-01-01");
    if (done.ok) await setTaskDone(acme, rep, done.task.id, true);

    const tasks = await listCompanyTasks(acme, id);

    expect(tasks.map((t) => t.title)).toEqual([
      "sooner",
      "later",
      "no date",
      // Completed stays on the list, at the bottom — crossing something out
      // is most of the reward.
      "finished",
    ]);
  });

  it("leaves out a removed task", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    const made = await createTask(acme, rep, {
      companyId: id,
      title: "Gone",
      dueOn: null,
      assigneeId: null,
    });
    if (!made.ok) throw new Error("setup");

    await removeTask(acme, rep, made.task.id);

    expect(await listCompanyTasks(acme, id)).toEqual([]);
    // Soft delete: crm_app has no DELETE on this table.
    expect((await stored(made.task.id)).deleted_at).not.toBeNull();
  });

  it("cannot read another tenant's tasks", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));
    await createTask(other, otherRep, {
      companyId: theirs,
      title: "Theirs",
      dueOn: null,
      assigneeId: null,
    });

    expect(await listCompanyTasks(acme, theirs)).toEqual([]);
  });
});

describe("setTaskDone", () => {
  it("completes a task and logs the work", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    const made = await createTask(acme, rep, {
      companyId: id,
      title: "Send the deck",
      dueOn: null,
      assigneeId: null,
    });
    if (!made.ok) throw new Error("setup");

    const result = await setTaskDone(acme, rep, made.task.id, true);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.task.completedAt).not.toBeNull();
    expect(result.task.completedByName).toBe("Acme Rep");

    // Finishing work is something that happened, so the account's log says so.
    const log = await activities(id);
    expect(log).toEqual([{ kind: "task", subject: "Completed: Send the deck" }]);
  });

  it("does not move the timestamp or log twice when completed again", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    const made = await createTask(acme, rep, {
      companyId: id,
      title: "Once",
      dueOn: null,
      assigneeId: null,
    });
    if (!made.ok) throw new Error("setup");

    await setTaskDone(acme, rep, made.task.id, true);
    const first = (await stored(made.task.id)).completed_at;
    const again = await setTaskDone(acme, rep, made.task.id, true);

    expect(again).toEqual({ ok: false, reason: "not-found" });
    expect((await stored(made.task.id)).completed_at).toEqual(first);
    expect(await activities(id)).toHaveLength(1);
  });

  it("reopens without logging anything", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    const made = await createTask(acme, rep, {
      companyId: id,
      title: "Reopen me",
      dueOn: null,
      assigneeId: null,
    });
    if (!made.ok) throw new Error("setup");

    await setTaskDone(acme, rep, made.task.id, true);
    const back = await setTaskDone(acme, rep, made.task.id, false);

    expect(back.ok).toBe(true);
    const row = await stored(made.task.id);
    expect(row.completed_at).toBeNull();
    expect(row.completed_by).toBeNull();

    // Still one entry: reopening corrects a mistake, it is not a second
    // piece of work.
    expect(await activities(id)).toHaveLength(1);
  });

  it("cannot complete another tenant's task", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));
    const made = await createTask(other, otherRep, {
      companyId: theirs,
      title: "Theirs",
      dueOn: null,
      assigneeId: null,
    });
    if (!made.ok) throw new Error("setup");

    expect(await setTaskDone(acme, rep, made.task.id, true)).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect((await stored(made.task.id)).completed_at).toBeNull();
  });
});
