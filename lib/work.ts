import { day, id, text } from "./validation";
export const TASK_STATUSES = [
  "todo",
  "in_progress",
  "blocked",
  "done",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};
/**
 * How often a finished task comes back.
 *
 * The next occurrence is created by a database trigger when the task is
 * completed, not by whichever screen completed it — a task can be finished
 * from five places and they would not all remember. It is dated from when the
 * task was *due*, so a weekly Monday commitment stays on Mondays, and it skips
 * forward past today so finishing three weeks late yields next week's task
 * rather than three overdue ones.
 */
export const RECURRENCES = ["none", "weekly", "biweekly", "monthly"] as const;
export type Recurrence = (typeof RECURRENCES)[number];
export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  none: "Does not repeat",
  weekly: "Every week",
  biweekly: "Every two weeks",
  monthly: "Every month",
};
export type WorkInput = {
  title: string;
  description: string;
  companyId: number | null;
  dealId?: number | null;
  teamId: number | null;
  sprintId: number | null;
  assigneeId: number | null;
  dueOn: string | null;
  priority: "low" | "normal" | "high" | "urgent";
  status: TaskStatus;
  /** Omitted by callers that do not know about it; an edit then keeps what the task had. */
  recurrence?: Recurrence;
  /**
   * The person the task is about (migration 0058). Like `recurrence`:
   * undefined means "not said", so the bulk editor and the API leave it as
   * it was; null clears it.
   */
  contactId?: number | null;
};
export function validWork(input: WorkInput) {
  return (
    !!input &&
    (input.dealId == null || id(input.dealId)) &&
    (input.contactId == null || id(input.contactId)) &&
    text(input.title, 200, true) &&
    text(input.description, 5000) &&
    [input.companyId, input.teamId, input.sprintId, input.assigneeId].every(
      (v) => v === null || id(v),
    ) &&
    (input.sprintId === null || input.teamId !== null) &&
    (input.dueOn === null || day(input.dueOn)) &&
    TASK_STATUSES.includes(input.status) &&
    ["low", "normal", "high", "urgent"].includes(input.priority) &&
    (input.recurrence === undefined || RECURRENCES.includes(input.recurrence))
  );
}
export type SprintInput = {
  teamId: number;
  name: string;
  goal: string;
  startsOn: string;
  endsOn: string;
};
export function validSprint(input: SprintInput) {
  return (
    !!input &&
    id(input.teamId) &&
    text(input.name, 100, true) &&
    text(input.goal, 2000) &&
    day(input.startsOn) &&
    day(input.endsOn) &&
    input.startsOn <= input.endsOn
  );
}
export type WorkFilters = {
  team: number | null;
  sprint: number | null;
  assignee: number | "all" | "unassigned";
  overdue: boolean;
  archived: boolean;
  q: string;
};
export function workFilters(
  params: Record<string, string | string[] | undefined>,
  userId: number,
): WorkFilters {
  const one = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string) : "";
  const number = (key: string) =>
    id(Number(one(key))) ? Number(one(key)) : null;
  return {
    team: number("team"),
    sprint: one("sprint") === "backlog" ? 0 : number("sprint"),
    assignee:
      one("assignee") === "me"
        ? userId
        : one("assignee") === "unassigned"
          ? "unassigned"
          : (number("assignee") ?? "all"),
    overdue: one("overdue") === "true",
    archived: one("archived") === "true",
    q: one("q").slice(0, 200),
  };
}
