import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { saveWorkTask } from "@/lib/db/work-management";

/**
 * A finished recurring task leaves the next one behind.
 *
 * The successor is made by a trigger, so every one of these goes through the
 * application role with a tenant scope set — the trigger's INSERT has to pass
 * row-level security and the runtime's grants on its own, and a test that
 * completed the task as the migrator would prove nothing about that.
 *
 * The cases are the ones a simple "add seven days" gets wrong: a task
 * finished late, a task finished twice, and a task with no date at all.
 */

let acme: number;
let rep: number;

const BASE = {
  title: "Prepare the pipeline review",
  description: "",
  companyId: null,
  dealId: null,
  teamId: null,
  sprintId: null,
  assigneeId: null as number | null,
  dueOn: null as string | null,
  priority: "normal" as const,
  status: "todo" as const,
};

async function successors(of: number) {
  return migrator<
    {
      id: string;
      due: string | null;
      recurrence: string;
      status: string;
      title: string;
      assignee_id: string | null;
      sprint_id: string | null;
    }[]
  >`SELECT id, to_char(due_on, 'YYYY-MM-DD') AS due, recurrence, status, title, assignee_id, sprint_id
      FROM tasks WHERE recurred_from = ${of}`;
}

/** Completes a task the way a person does: as the app, inside their workspace. */
async function complete(id: number) {
  await asOrg(acme, (tx) =>
    tx`UPDATE tasks SET status = 'done', completed_by = ${rep} WHERE id = ${id}`,
  );
}

async function offset(days: number) {
  const [row] = await migrator<{ day: string }[]>`
    SELECT to_char(current_date + ${days}::int, 'YYYY-MM-DD') AS day`;
  return row!.day;
}

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

async function create(input: Partial<typeof BASE> & { recurrence?: string }) {
  const result = await saveWorkTask(acme, rep, {
    ...BASE,
    ...input,
  } as Parameters<typeof saveWorkTask>[2]);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

it("creates next week's task, dated from when this one was due", async () => {
  const due = await offset(0);
  const id = await create({ recurrence: "weekly", dueOn: due, assigneeId: rep });

  await complete(id);

  const next = await successors(id);
  expect(next).toHaveLength(1);
  expect(next[0]!.due).toBe(await offset(7));
  // It carries on as the same commitment for the same person…
  expect(next[0]!.title).toBe(BASE.title);
  expect(Number(next[0]!.assignee_id)).toBe(rep);
  expect(next[0]!.recurrence).toBe("weekly");
  // …and starts open, in the backlog, not inside a sprint that has finished.
  expect(next[0]!.status).toBe("todo");
  expect(next[0]!.sprint_id).toBeNull();
});

it("skips the occurrences that were missed rather than creating them overdue", async () => {
  // Due three and a half weeks ago, finished today.
  const id = await create({ recurrence: "weekly", dueOn: await offset(-24) });

  await complete(id);

  const next = await successors(id);
  expect(next).toHaveLength(1);
  // -24 + 7·4 = +4: the first occurrence that is still in the future, on the
  // same weekday the task has always fallen on.
  expect(next[0]!.due).toBe(await offset(4));
});

it("creates one successor however many times the task is finished", async () => {
  const id = await create({ recurrence: "weekly", dueOn: await offset(0) });

  await complete(id);
  await asOrg(acme, (tx) => tx`UPDATE tasks SET status = 'todo' WHERE id = ${id}`);
  await complete(id);

  // Reopening and finishing again must not put two copies of next week's
  // commitment on the board.
  expect(await successors(id)).toHaveLength(1);
});

it("does nothing for a task that does not repeat", async () => {
  const id = await create({ dueOn: await offset(0) });
  await complete(id);
  expect(await successors(id)).toHaveLength(0);
});

it("repeats from the day it was finished when it never had a date", async () => {
  const id = await create({ recurrence: "biweekly" });
  await complete(id);

  const next = await successors(id);
  expect(next).toHaveLength(1);
  expect(next[0]!.due).toBe(await offset(14));
});

it("keeps a task's recurrence when an edit does not mention it", async () => {
  const id = await create({ recurrence: "monthly", dueOn: await offset(3) });

  // The bulk editor and the API both save tasks without this field. Neither
  // should silently switch a monthly commitment off.
  const edited = await saveWorkTask(
    acme,
    rep,
    { ...BASE, title: "Renamed", dueOn: await offset(3) },
    { id, revision: 1 },
  );
  expect(edited.ok).toBe(true);

  const [row] = await migrator<{ recurrence: string; title: string }[]>`
    SELECT recurrence, title FROM tasks WHERE id = ${id}`;
  expect(row!.title).toBe("Renamed");
  expect(row!.recurrence).toBe("monthly");
});
