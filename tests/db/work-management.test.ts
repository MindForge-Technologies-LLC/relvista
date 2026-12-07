import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, truncateAll, closeAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  saveWorkTask,
  workTaskDetail,
  taskBoard,
  workOptions,
  saveSprint,
  transitionSprint,
  sprintHistory,
  archiveWorkTask,
  remindMyDueTasks,
} from "@/lib/db/work-management";
import { setTaskDone, removeTask } from "@/lib/db/tasks";
import { workFilters, type WorkInput } from "@/lib/work";
let org: number,
  actor: number,
  other: number,
  outsider: number,
  team: number,
  secondTeam: number;
const input: WorkInput = {
  title: "Prepare proposal",
  description: "Discuss requirements",
  companyId: null,
  teamId: null,
  sprintId: null,
  assigneeId: null,
  dueOn: "2020-01-15",
  priority: "high",
  status: "todo",
};
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Work','work','owner@work.test','Owner')`;
  org = Number(a.org_id);
  actor = Number(a.user_id);
  const [b] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Other','other','other@work.test','Other')`;
  other = Number(b.org_id);
  outsider = Number(b.user_id);
  const rows = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO teams(org_id,name,slug) VALUES (${org},'Sales','sales'),(${org},'Success','success') RETURNING id`,
  );
  team = Number(rows[0].id);
  secondTeam = Number(rows[1].id);
  await asOrg(
    org,
    (tx) =>
      tx`INSERT INTO team_members(org_id,team_id,user_id) VALUES(${org},${team},${actor})`,
  );
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
async function task(overrides: Partial<WorkInput> = {}) {
  const result = await saveWorkTask(org, actor, { ...input, ...overrides });
  if (!result.ok) throw new Error(result.error);
  return (await workTaskDetail(org, result.id))!.task;
}
async function sprint(teamId = team) {
  const result = await saveSprint(org, actor, {
    teamId,
    name: "November cycle",
    goal: "Close proposals",
    startsOn: "2026-11-10",
    endsOn: "2026-11-24",
  });
  if (!result.ok) throw new Error(result.error);
  return result.id;
}
it("rejects foreign references and invalid dates before creating work", async () => {
  expect(
    await saveWorkTask(org, actor, { ...input, assigneeId: outsider }),
  ).toMatchObject({ ok: false });
  expect(
    await saveWorkTask(org, actor, { ...input, dueOn: "2026-02-31" }),
  ).toMatchObject({ ok: false });
  expect(
    await saveWorkTask(other, outsider, { ...input, teamId: team }),
  ).toMatchObject({ ok: false });
  expect(
    await saveWorkTask(org, actor, {
      ...input,
      teamId: secondTeam,
      assigneeId: actor,
    }),
  ).toMatchObject({ ok: false });
  const cycle = await sprint();
  expect(
    await saveWorkTask(org, actor, {
      ...input,
      teamId: secondTeam,
      sprintId: cycle,
    }),
  ).toMatchObject({ ok: false });
});
it("filters the board, preserves history and detects stale updates", async () => {
  const t = await task({ teamId: team, assigneeId: actor });
  await task({ status: "blocked", dueOn: null });
  const board = await taskBoard(
    org,
    workFilters({ team: String(team), assignee: "me", overdue: "true" }, actor),
  );
  expect(board.total).toBe(1);
  expect(board.tasks[0].id).toBe(t.id);
  expect(board.overdue).toBe(1);
  expect(await workTaskDetail(other, t.id)).toBeNull();
  expect(
    await saveWorkTask(
      org,
      actor,
      { ...t, status: "in_progress" },
      { id: t.id, revision: t.revision },
    ),
  ).toMatchObject({ ok: true });
  expect(
    await saveWorkTask(
      org,
      actor,
      { ...t, status: "done" },
      { id: t.id, revision: t.revision },
    ),
  ).toMatchObject({ ok: false });
  const detail = (await workTaskDetail(org, t.id))!;
  expect(detail.task.status).toBe("in_progress");
  expect(detail.history[0].actor_name).toBe("Owner");
  expect(detail.history[0].before_data?.status).toBe("todo");
  expect(detail.history[0].after_data.status).toBe("in_progress");
});
it("keeps legacy completion and board statuses consistent", async () => {
  const t = await task();
  expect(await setTaskDone(org, actor, t.id, true)).toMatchObject({ ok: true });
  expect((await workTaskDetail(org, t.id))!.task.status).toBe("done");
  expect(await setTaskDone(org, actor, t.id, false)).toMatchObject({
    ok: true,
  });
  expect((await workTaskDetail(org, t.id))!.task.status).toBe("todo");
  const [row] = await asOrg(
    org,
    (tx) =>
      tx<
        { status: string }[]
      >`INSERT INTO tasks(org_id,title,completed_at,completed_by) VALUES(${org},'Already done',now(),${actor}) RETURNING status`,
  );
  expect(row.status).toBe("done");
});
it("allows one active sprint per team and refuses unfinished work", async () => {
  const a = await sprint(),
    b = await sprint(),
    c = await sprint(secondTeam);
  const starts = await Promise.all([
    transitionSprint(org, actor, a, 1, "active"),
    transitionSprint(org, actor, b, 1, "active"),
  ]);
  expect(starts.filter((r) => r.ok)).toHaveLength(1);
  expect(await transitionSprint(org, actor, c, 1, "active")).toMatchObject({
    ok: true,
  });
  const active = starts[0].ok ? a : b;
  const t = await task({ teamId: team, sprintId: active });
  expect(
    await transitionSprint(org, actor, active, 2, "completed"),
  ).toMatchObject({ ok: false });
  expect(
    await saveWorkTask(
      org,
      actor,
      { ...t, status: "done" },
      { id: t.id, revision: t.revision },
    ),
  ).toMatchObject({ ok: true });
  expect(
    await transitionSprint(org, actor, active, 2, "completed"),
  ).toMatchObject({ ok: true });
  const done = (await workTaskDetail(org, t.id))!.task;
  expect(
    await saveWorkTask(
      org,
      actor,
      { ...done, sprintId: null },
      { id: done.id, revision: done.revision },
    ),
  ).toMatchObject({ ok: false });
  expect(
    await archiveWorkTask(org, actor, done.id, done.revision, true),
  ).toMatchObject({ ok: false });
  expect(await setTaskDone(org, actor, done.id, false)).toMatchObject({
    ok: false,
  });
  expect(await removeTask(org, actor, done.id)).toMatchObject({ ok: false });
  expect(
    (await workOptions(org)).sprints.find((s) => s.id === active),
  ).toMatchObject({ status: "completed", total: 1, done: 1 });
});
it("retains sprint scope removals in the append-only history", async () => {
  const cycle = await sprint();
  const t = await task({ teamId: team, sprintId: cycle });
  expect(
    await saveWorkTask(
      org,
      actor,
      { ...t, sprintId: null },
      { id: t.id, revision: t.revision },
    ),
  ).toMatchObject({ ok: true });
  const history = await sprintHistory(org, cycle);
  expect(
    history?.some(
      (e) =>
        e.entity_type === "tasks" &&
        e.before_data?.sprint_id === cycle &&
        e.after_data.sprint_id === null,
    ),
  ).toBe(true);
  expect(await sprintHistory(other, cycle)).toBeNull();
  await expect(
    asOrg(org, (tx) => tx`UPDATE audit_events SET actor_name='forged'`),
  ).rejects.toThrow(/permission denied/i);
  await expect(
    asOrg(org, (tx) => tx`DELETE FROM audit_events`),
  ).rejects.toThrow(/permission denied/i);
  await expect(
    asOrg(
      org,
      (tx) =>
        tx`INSERT INTO audit_events(org_id,entity_type,entity_id,operation,after_data) VALUES(${org},'tasks',1,'created','{}')`,
    ),
  ).rejects.toThrow(/permission denied/i);
  expect(await app`SELECT * FROM audit_events`).toEqual([]);
});
it("archives and restores with revisions and deduplicates due reminders", async () => {
  const t = await task({ assigneeId: actor });
  const sent = await Promise.all([
    remindMyDueTasks(org, actor),
    remindMyDueTasks(org, actor),
  ]);
  expect(sent.reduce((a, b) => a + b)).toBe(1);
  expect(await remindMyDueTasks(other, outsider)).toBe(0);
  expect(
    await archiveWorkTask(org, actor, t.id, t.revision, true),
  ).toMatchObject({ ok: true });
  expect((await taskBoard(org, workFilters({}, actor))).total).toBe(0);
  const archived = (await workTaskDetail(org, t.id))!.task;
  expect(
    await archiveWorkTask(org, actor, t.id, archived.revision, false),
  ).toMatchObject({ ok: true });
  expect((await taskBoard(org, workFilters({}, actor))).total).toBe(1);
});
it("serializes sprint completion against adding unfinished work", async () => {
  const cycle = await sprint();
  await transitionSprint(org, actor, cycle, 1, "active");
  const [finish, add] = await Promise.all([
    transitionSprint(org, actor, cycle, 2, "completed"),
    saveWorkTask(org, actor, { ...input, teamId: team, sprintId: cycle }),
  ]);
  expect(finish.ok && add.ok).toBe(false);
  expect(finish.ok || add.ok).toBe(true);
});
