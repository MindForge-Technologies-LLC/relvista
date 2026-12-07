"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import Avatar from "@/components/_ui/avatar";
import { Checkbox } from "@/components/_ui/checkbox";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  createTaskAction,
  loadTasksAction,
  removeTaskAction,
  setTaskDoneAction,
} from "@/app/actions/tasks";
import type { Member } from "@/lib/db/org";
import type { Task } from "@/lib/db/tasks";
import { cn } from "@/lib/utils";

/**
 * Tasks on an account.
 *
 * The panel has shown a task count since it was built and there was nowhere
 * to create, read, finish or assign one — the number was traceable to a row
 * nobody could reach. This is the screen that number was always describing.
 *
 * ## Loaded here, not with the panel
 *
 * Same reasoning as the detail figures: the panel opens over a list of up to
 * five hundred rows, and fetching every account's tasks to serve the one
 * that might be opened is a query per row on every render.
 *
 * ## Completed tasks stay
 *
 * Crossing something out is most of the reward, and a list that empties
 * itself as you work leaves no sense of what was done.
 */

const UNASSIGNED = "unassigned";

/** Local midnight, not UTC — "overdue" should turn over when the user's day
 *  does, and toISOString() would roll it at the wrong hour west of UTC. */
function today() {
  const now = new Date();
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
}

function dueLabel(dueOn: string) {
  const [y, m, d] = dueOn.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(y!, m! - 1, d!));
}

export default function TasksSection({
  companyId,
  members,
  canEdit,
}: {
  companyId: string;
  members: Member[];
  canEdit: boolean;
}) {
  const [loaded, setLoaded] = useState<{ key: string; tasks: Task[] } | null>(
    null,
  );
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [assignee, setAssignee] = useState<string>(UNASSIGNED);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    const requested = companyId;

    loadTasksAction(Number(companyId)).then((result) => {
      if (!active) return;
      // The result carries the key it answers, so a slow reply for the
      // previous account cannot paint itself under this one.
      setLoaded({ key: requested, tasks: result.ok ? result.tasks : [] });
    });

    return () => {
      active = false;
    };
  }, [companyId]);

  const tasks = loaded?.key === companyId ? loaded.tasks : null;

  function apply(
    run: () => Promise<{ ok: boolean; tasks?: Task[]; error?: string }>,
  ) {
    setError(null);
    startTransition(async () => {
      const result = await run();
      if (!result.ok) {
        setError(result.error ?? "That did not work. Please try again.");
        return;
      }
      if (result.tasks) setLoaded({ key: companyId, tasks: result.tasks });
    });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length === 0) {
      setError("A task needs a title.");
      return;
    }

    apply(async () => {
      const result = await createTaskAction({
        companyId: Number(companyId),
        title: trimmed,
        dueOn: dueOn || null,
        assigneeId: assignee === UNASSIGNED ? null : Number(assignee),
      });
      if (result.ok) {
        setTitle("");
        setDueOn("");
      }
      return result;
    });
  }

  const now = today();

  return (
    <div className="flex flex-col gap-3">
      {canEdit && (
        <form onSubmit={add} className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Input
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (error) setError(null);
              }}
              placeholder="Add a task…"
              aria-label="Task title"
              autoComplete="off"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={pending}
            >
              Add
            </Button>
          </div>

          <div className="flex gap-2">
            <Input
              type="date"
              value={dueOn}
              onChange={(event) => setDueOn(event.target.value)}
              aria-label="Due date"
              className="w-[150px]"
            />
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger aria-label="Assignee" className="flex-1">
                <SelectValue placeholder="Unassigned" />
              </SelectTrigger>
              <SelectContent>
                {members.map((member) => (
                  <SelectItem key={member.id} value={String(member.id)}>
                    {member.name}
                  </SelectItem>
                ))}
                <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="text-danger caption-style">
          {error}
        </p>
      )}

      {tasks === null ? (
        <p className="text-faint caption-style">Loading…</p>
      ) : tasks.length === 0 ? (
        <p className="text-faint caption-style">
          {canEdit
            ? "No tasks yet. Add the next thing somebody owes this account."
            : "No tasks on this account."}
        </p>
      ) : (
        <ul className="flex flex-col">
          {tasks.map((task) => {
            const done = task.completedAt !== null;
            const overdue = !done && task.dueOn !== null && task.dueOn < now;

            return (
              <li
                key={task.id}
                className="border-border flex items-center gap-3 border-b py-2 last:border-b-0"
              >
                <Checkbox
                  checked={done}
                  disabled={!canEdit || pending}
                  aria-label={`${done ? "Reopen" : "Complete"} ${task.title}`}
                  onCheckedChange={() =>
                    apply(() =>
                      setTaskDoneAction(task.id, !done, Number(companyId)),
                    )
                  }
                />

                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={cn(
                      "truncate text-[13px] leading-tight",
                      done && "text-subtle line-through",
                    )}
                  >
                    {task.title}
                  </span>
                  {(task.dueOn || task.assigneeName) && (
                    <span className="caption-style mt-0.5 flex items-center gap-2">
                      {task.dueOn && (
                        <span
                          className={overdue ? "text-danger" : "text-subtle"}
                        >
                          {overdue ? "Overdue · " : ""}
                          {dueLabel(task.dueOn)}
                        </span>
                      )}
                      {task.assigneeName && (
                        <span className="text-subtle truncate">
                          {task.assigneeName}
                        </span>
                      )}
                    </span>
                  )}
                </span>

                {task.assigneeName && (
                  <Avatar
                    src={task.assigneeAvatar}
                    alt=""
                    name={task.assigneeName}
                    className="size-[18px] shrink-0"
                  />
                )}

                {canEdit && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    aria-label={`Remove ${task.title}`}
                    onClick={() =>
                      apply(() => removeTaskAction(task.id, Number(companyId)))
                    }
                  >
                    Remove
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
