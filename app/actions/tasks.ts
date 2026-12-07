"use server";

import { billingWriteError } from "@/lib/db/billing";

import { day, id as validId } from "@/lib/validation";
import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { listMembers } from "@/lib/db/org";
import {
  createTask,
  listCompanyTasks,
  removeTask,
  setTaskDone,
  type Task,
} from "@/lib/db/tasks";

/**
 * Tasks on an account.
 *
 * ## Who may
 *
 * Everyone except a viewer, the same bar as adding a company or scoring one.
 * Completing somebody else's task is allowed on purpose: work gets handed
 * over, people go on holiday, and a CRM that makes you find the right
 * colleague before a job can be ticked off is one where nothing gets ticked
 * off. Who finished it is recorded either way.
 *
 * ## Due dates are days
 *
 * `due_on` is a `date`. The action accepts `YYYY-MM-DD` and nothing else —
 * parsing a free-form string here would hand the column whatever the
 * browser's locale produced.
 */

export type TaskListResult =
  | { ok: true; tasks: Task[] }
  | { ok: false; error: string };

export type TaskWriteResult =
  | { ok: true; tasks: Task[] }
  | { ok: false; error: string };

function companyIdFrom(value: unknown) {
  return validId(value) ? (value as number) : null;
}

export async function loadTasksAction(
  companyIdInput: number,
): Promise<TaskListResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const companyId = companyIdFrom(companyIdInput);
  if (companyId === null) return { ok: false, error: "That is not a company." };

  // Reading is allowed for every role, viewers included.
  return { ok: true, tasks: await listCompanyTasks(context.org.id, companyId) };
}

export async function createTaskAction(input: {
  companyId: number;
  title: string;
  dueOn: string | null;
  assigneeId: number | null;
}): Promise<TaskWriteResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot add tasks." };
  }

  const companyId = companyIdFrom(input?.companyId);
  if (companyId === null) return { ok: false, error: "That is not a company." };

  const title = String(input.title ?? "").trim();
  if (title.length < 1 || title.length > 200) {
    return { ok: false, error: "A task needs a title, up to 200 characters." };
  }

  let dueOn: string | null = null;
  if (input.dueOn) {
    if (!day(input.dueOn)) {
      return { ok: false, error: "That due date is not valid." };
    }
    dueOn = input.dueOn;
  }

  // An assignee has to be somebody in this workspace. The foreign key would
  // accept any user row, including one from another organisation.
  let assigneeId: number | null = null;
  if (input.assigneeId !== null && input.assigneeId !== undefined) {
    const members = await listMembers(context.org.id);
    const member = members.find((m) => m.id === Number(input.assigneeId));
    if (!member)
      return { ok: false, error: "That person is not in this workspace." };
    assigneeId = member.id;
  }

  try {
    const result = await createTask(context.org.id, context.user.id, {
      companyId,
      title,
      dueOn,
      assigneeId,
    });
    if (!result.ok) {
      return { ok: false, error: "That account is not in this workspace." };
    }

    refresh();
    return {
      ok: true,
      tasks: await listCompanyTasks(context.org.id, companyId),
    };
  } catch {
    return { ok: false, error: "Could not add that task. Please try again." };
  }
}

export async function setTaskDoneAction(
  taskId: number,
  done: boolean,
  companyIdInput: number,
): Promise<TaskWriteResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot change tasks." };
  }

  const id = companyIdFrom(taskId);
  const companyId = companyIdFrom(companyIdInput);
  if (id === null || companyId === null) {
    return { ok: false, error: "That task is not available." };
  }

  const result = await setTaskDone(
    context.org.id,
    context.user.id,
    id,
    Boolean(done),
  );
  if (!result.ok) {
    // Already in the state asked for, or not this tenant's row. The two are
    // not distinguished: which ids exist elsewhere is nobody's business.
    return { ok: false, error: "That task has already changed." };
  }

  refresh();
  return { ok: true, tasks: await listCompanyTasks(context.org.id, companyId) };
}

export async function removeTaskAction(
  taskId: number,
  companyIdInput: number,
): Promise<TaskWriteResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot remove tasks." };
  }

  const id = companyIdFrom(taskId);
  const companyId = companyIdFrom(companyIdInput);
  if (id === null || companyId === null) {
    return { ok: false, error: "That task is not available." };
  }

  const removed = await removeTask(context.org.id, context.user.id, id);
  if (!removed.ok) return { ok: false, error: "That task is already gone." };

  refresh();
  return { ok: true, tasks: await listCompanyTasks(context.org.id, companyId) };
}
