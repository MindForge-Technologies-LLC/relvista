"use client";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  BoardLayout,
  BoardHeader,
  BoardColumns,
} from "@/components/_common/board/board-layout";
import BoardColumn from "@/components/_common/board/board-column";
import BoardCard from "@/components/_common/board/board-card";
import BoardCardMeta from "@/components/_common/board/board-card-meta";
import Button from "@/components/_ui/button";
import Tag from "@/components/_ui/tag";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/_ui/dialog";
import { saveTaskAction } from "@/app/actions/work";
import {
  TASK_STATUSES,
  TASK_LABELS,
  type TaskStatus,
  type WorkFilters,
} from "@/lib/work";
import type {
  taskBoard,
  WorkTask,
  WorkOptions,
} from "@/lib/db/work-management";
import { formatCloseDate } from "@/lib/deals";
import TaskEditor from "./task-editor";
import PlusIcon from "@/public/assets/images/_common/plus.svg";

const DOTS: Record<TaskStatus, string> = {
  todo: "bg-trend",
  in_progress: "bg-trend",
  blocked: "bg-danger",
  done: "bg-success",
};
const DESTINATIONS = TASK_STATUSES.map((id) => ({ id, name: TASK_LABELS[id] }));
type Choice = { id: number; name: string };

export default function TasksBoard({
  board,
  options,
  filters,
  canEdit,
  companies,
  members,
  filterBar,
}: {
  board: Awaited<ReturnType<typeof taskBoard>>;
  options: WorkOptions;
  filters: WorkFilters;
  canEdit: boolean;
  companies: Choice[];
  members: Choice[];
  filterBar: ReactNode;
}) {
  const [tasks, applyMove] = useOptimistic(
    board.tasks,
    (current: WorkTask[], move: { id: number; status: TaskStatus }) =>
      current.map((t) =>
        t.id === move.id
          ? {
              ...t,
              status: move.status,
              overdue: move.status === "done" ? false : t.overdue,
            }
          : t,
      ),
  );
  const [pending, start] = useTransition();
  const [movingId, setMovingId] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<TaskStatus | null>(null);
  const router = useRouter();
  const frozen = new Set(
    options.sprints.filter((s) => s.status === "completed").map((s) => s.id),
  );
  const canMove = canEdit && !filters.archived && !pending;
  const writable = (t: WorkTask) =>
    !t.archived && !(t.sprintId && frozen.has(t.sprintId));
  function move(id: number, status: TaskStatus) {
    setDraggingId(null);
    const task = tasks.find((t) => t.id === id);
    if (!canMove || !task || !writable(task) || task.status === status) return;
    start(async () => {
      applyMove({ id, status });
      setMovingId(id);
      setError("");
      try {
        const r = await saveTaskAction(
          { ...task, status },
          { id, revision: task.revision },
        );
        if (!r.ok) setError(r.error);
        else setMessage(`${task.title} moved to ${TASK_LABELS[status]}.`);
      } catch {
        setError("Could not move the task. Try again.");
      } finally {
        setMovingId(null);
      }
    });
  }
  const shown = tasks.filter((t) => !filters.overdue || t.overdue);
  // As on the deals board, a capped column keeps the true server aggregate.
  // Visible-card counts are safe for optimistic feedback only when nothing is hidden.
  return (
    <BoardLayout label="Team task board">
      <BoardHeader
        title="Team task board"
        summary={
          <>
            {board.total} matching tasks · {board.overdue} overdue
          </>
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              href={`/sprints${filters.team ? `?team=${filters.team}` : ""}`}
            >
              Team sprints
            </Button>
            {canEdit && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setAdding("todo")}
              >
                <PlusIcon aria-hidden className="size-3" />
                New task
              </Button>
            )}
          </>
        }
      />
      {filterBar}
      <p aria-live="polite" className="sr-only">
        {message}
      </p>
      {error && (
        <p role="alert" className="text-danger px-4 py-2 text-[13px]">
          {error}
        </p>
      )}
      <BoardColumns>
        {TASK_STATUSES.map((status) => {
          const items = shown.filter((t) => t.status === status);
          const hidden = Math.max(
            0,
            (board.counts[status] ?? 0) -
              board.tasks.filter((t) => t.status === status).length,
          );
          return (
            <BoardColumn
              key={status}
              title={TASK_LABELS[status]}
              count={hidden ? board.counts[status] : items.length}
              dotClass={DOTS[status]}
              canMove={canMove}
              draggingId={draggingId}
              itemIds={items.map((t) => t.id)}
              onMove={(id) => move(id, status)}
              onAdd={canEdit ? () => setAdding(status) : undefined}
              addLabel={`New task in ${TASK_LABELS[status]}`}
              emptyLabel={canMove ? "Drop a task here" : "No tasks"}
              hidden={hidden}
            >
              {items.map((task) => (
                <BoardCard
                  key={task.id}
                  title={task.title}
                  subtitle={
                    [task.company, task.team].filter(Boolean).join(" · ") ||
                    "No account or team"
                  }
                  destinations={DESTINATIONS}
                  currentId={task.status}
                  destinationLabel="status"
                  canMove={canMove && !!writable(task)}
                  moving={movingId === task.id}
                  onMove={(status) => move(task.id, status)}
                  onOpen={() => router.push(`/tasks/${task.id}`)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", String(task.id));
                    e.dataTransfer.effectAllowed = "move";
                    setDraggingId(task.id);
                  }}
                  onDragEnd={() => setDraggingId(null)}
                  footer={
                    <BoardCardMeta
                      dateLabel={
                        task.dueOn
                          ? `${task.overdue ? "Overdue · " : ""}${formatCloseDate(task.dueOn)}`
                          : null
                      }
                      emptyLabel="No due date"
                      overdue={task.overdue}
                      person={task.assignee}
                    />
                  }
                >
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <Tag
                      tone={
                        task.priority === "urgent"
                          ? "red"
                          : task.priority === "high"
                            ? "amber"
                            : "neutral"
                      }
                      size="sm"
                    >
                      {task.priority}
                    </Tag>
                    {task.sprint && (
                      <span className="text-subtle truncate text-[12px]">
                        {task.sprint}
                      </span>
                    )}
                  </div>
                </BoardCard>
              ))}
            </BoardColumn>
          );
        })}
      </BoardColumns>
      <p className="text-faint border-border shrink-0 border-t px-4 py-2 text-[12px]">
        Open a task to edit details. Due reminders arrive in-app when you visit
        this board.
      </p>
      {adding && (
        <Dialog open onOpenChange={(open) => !open && setAdding(null)}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>New task</DialogTitle>
              <DialogDescription>
                Add a task to the team board.
              </DialogDescription>
            </DialogHeader>
            <TaskEditor
              layout="dialog"
              options={options}
              companies={companies}
              members={members}
              canEdit={canEdit}
              teamId={filters.team}
              sprintId={
                filters.sprint &&
                options.sprints.some(
                  (s) =>
                    s.id === filters.sprint &&
                    s.teamId === filters.team &&
                    s.status !== "completed",
                )
                  ? filters.sprint
                  : null
              }
              defaultStatus={adding}
              onSaved={() => {
                setAdding(null);
                router.refresh();
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </BoardLayout>
  );
}
