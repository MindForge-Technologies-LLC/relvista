"use server";
import { planRefusal } from "@/lib/auth/plan";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import {
  saveWorkTask,
  archiveWorkTask,
  saveSprint,
  transitionSprint,
} from "@/lib/db/work-management";
import {
  validWork,
  validSprint,
  type WorkInput,
  type SprintInput,
} from "@/lib/work";
import { id } from "@/lib/validation";
export async function saveTaskAction(
  input: WorkInput,
  existing?: { id: number; revision: number },
) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  if (
    !validWork(input) ||
    (existing !== undefined &&
      (!existing || !id(existing.id) || !id(existing.revision)))
  )
    return { ok: false as const, error: "Check the task fields." };
  try {
    const r = await saveWorkTask(
      gate.context.org.id,
      gate.context.user.id,
      input,
      existing,
    );
    if (r.ok) refresh();
    return r;
  } catch {
    return {
      ok: false as const,
      error: "Could not save the task. Reload and try again.",
    };
  }
}
export async function archiveTaskAction(
  taskId: number,
  revision: number,
  archived: boolean,
) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  if (!id(taskId) || !id(revision) || typeof archived !== "boolean")
    return { ok: false as const, error: "Invalid task." };
  try {
    const r = await archiveWorkTask(
      gate.context.org.id,
      gate.context.user.id,
      taskId,
      revision,
      archived,
    );
    if (r.ok) refresh();
    return r;
  } catch {
    return { ok: false as const, error: "Could not update the task." };
  }
}
export async function saveSprintAction(
  input: SprintInput,
  existing?: { id: number; revision: number },
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("teams");
  if (refused) return refused;
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  if (
    !validSprint(input) ||
    (existing !== undefined &&
      (!existing || !id(existing.id) || !id(existing.revision)))
  )
    return { ok: false as const, error: "Check the sprint fields." };
  try {
    const r = await saveSprint(
      gate.context.org.id,
      gate.context.user.id,
      input,
      existing,
    );
    if (r.ok) refresh();
    return r;
  } catch {
    return { ok: false as const, error: "Could not save the sprint." };
  }
}
export async function transitionSprintAction(
  sprintId: number,
  revision: number,
  status: "active" | "completed",
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("teams");
  if (refused) return refused;
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  if (
    !id(sprintId) ||
    !id(revision) ||
    !["active", "completed"].includes(status)
  )
    return { ok: false as const, error: "Invalid sprint transition." };
  try {
    const r = await transitionSprint(
      gate.context.org.id,
      gate.context.user.id,
      sprintId,
      revision,
      status,
    );
    if (r.ok) refresh();
    return r;
  } catch {
    return {
      ok: false as const,
      error: "Could not update the sprint. Reload and try again.",
    };
  }
}
