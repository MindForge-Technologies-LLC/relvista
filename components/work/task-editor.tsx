"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveTaskAction, archiveTaskAction } from "@/app/actions/work";
import {
  RECURRENCES,
  RECURRENCE_LABELS,
  TASK_STATUSES,
  TASK_LABELS,
  type Recurrence,
  type WorkInput,
  type TaskStatus,
} from "@/lib/work";
import type { WorkTask, WorkOptions } from "@/lib/db/work-management";
import Button from "@/components/_ui/button";
import { DialogClose, DialogFooter } from "@/components/_ui/dialog";
import { cn } from "@/lib/utils";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import { Textarea } from "@/components/_ui/control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
type Choice = { id: number; name: string };

/** Same Field/Select/Input primitives as DealFields, shared by the page and board dialog. */
export default function TaskEditor({
  task,
  options,
  companies,
  members,
  canEdit,
  teamId = null,
  dealId = null,
  contactId = null,
  sprintId = null,
  defaultStatus = "todo",
  onSaved,
  layout = "page",
}: {
  task?: WorkTask;
  options: WorkOptions;
  companies: Choice[];
  members: Choice[];
  canEdit: boolean;
  teamId?: number | null;
  dealId?: number | null;
  /** Prefill from "New task" on a contact's page. */
  contactId?: number | null;
  sprintId?: number | null;
  defaultStatus?: TaskStatus;
  onSaved?: (id: number) => void;
  /**
   * `dialog` puts the actions in a DialogFooter and pads the body, matching
   * every other dialog. The same editor is the whole of /tasks/new, where a
   * bordered footer bar would be wrong, so the page keeps its inline action.
   */
  layout?: "page" | "dialog";
}) {
  const prefix = useId();
  const inDialog = layout === "dialog";
  const [input, setInput] = useState<WorkInput>(
    task ?? {
      title: "",
      description: "",
      companyId:
        options.deals.find((d) => d.id === dealId)?.companyId ??
        options.contacts.find((c) => c.id === contactId)?.companyId ??
        null,
      dealId,
      contactId,
      teamId,
      sprintId,
      assigneeId: null,
      dueOn: null,
      priority: "normal",
      status: defaultStatus,
      recurrence: "none",
    },
  );
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const frozen =
    !!task?.sprintId &&
    options.sprints.some(
      (s) => s.id === task.sprintId && s.status === "completed",
    );
  const disabled = !canEdit || pending || !!task?.archived || frozen;
  const allowedMembers =
    input.teamId === null
      ? members
      : members.filter((m) =>
          options.teamMembers.some(
            (tm) => tm.teamId === input.teamId && tm.userId === m.id,
          ),
        );
  function choices(
    label: string,
    key:
      | "dealId"
      | "companyId"
      | "contactId"
      | "teamId"
      | "sprintId"
      | "assigneeId",
    items: Choice[],
  ) {
    return (
      <Field label={label} htmlFor={`${prefix}-${key}`}>
        <Select
          disabled={disabled}
          value={input[key] == null ? "none" : String(input[key])}
          onValueChange={(raw) => {
            const value = raw === "none" ? null : Number(raw);
            setInput({
              ...input,
              [key]: value,
              ...(key === "companyId"
                ? {
                    dealId: null,
                    // Keep the contact only if they belong to the new account.
                    contactId: options.contacts.some(
                      (c) =>
                        c.id === input.contactId &&
                        (value === null || c.companyId === value),
                    )
                      ? input.contactId
                      : null,
                  }
                : {}),
              ...(key === "teamId" ? { sprintId: null, assigneeId: null } : {}),
            });
          }}
        >
          <SelectTrigger id={`${prefix}-${key}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">
              {key === "assigneeId" ? "Unassigned" : "None"}
            </SelectItem>
            {input[key] != null && !items.some((i) => i.id === input[key]) && (
              <SelectItem value={String(input[key])}>
                Unavailable selection
              </SelectItem>
            )}
            {items.map((i) => (
              <SelectItem key={i.id} value={String(i.id)}>
                {i.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  }
  return (
    <form
      className={inDialog ? "flex flex-col" : "space-y-4"}
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        start(async () => {
          try {
            const r = await saveTaskAction(
              input,
              task ? { id: task.id, revision: task.revision } : undefined,
            );
            if (r.ok) {
              if (onSaved) onSaved(r.id);
              else {
                router.push(`/tasks/${r.id}`);
                router.refresh();
              }
            } else setError(r.error);
          } catch {
            setError("Could not save the task.");
          }
        });
      }}
    >
      <fieldset
        disabled={disabled}
        className={cn("space-y-4", inDialog && "px-6 py-5")}
      >
        <Field label="Title" htmlFor={`${prefix}-title`} required>
          <Input
            id={`${prefix}-title`}
            required
            maxLength={200}
            value={input.title}
            onChange={(e) => setInput({ ...input, title: e.target.value })}
          />
        </Field>
        <Field label="Description" htmlFor={`${prefix}-description`}>
          <Textarea
            id={`${prefix}-description`}
            rows={4}
            maxLength={5000}
            value={input.description}
            onChange={(e) =>
              setInput({ ...input, description: e.target.value })
            }
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {choices("Account", "companyId", companies)}
          {choices(
            "Contact",
            "contactId",
            options.contacts.filter(
              (c) =>
                input.companyId === null || c.companyId === input.companyId,
            ),
          )}
          {choices(
            "Deal",
            "dealId",
            options.deals.filter((d) => d.companyId === input.companyId),
          )}
          {choices("Team", "teamId", options.teams)}
          {choices(
            "Sprint",
            "sprintId",
            options.sprints.filter(
              (s) => s.teamId === input.teamId && s.status !== "completed",
            ),
          )}
          {choices("Assignee", "assigneeId", allowedMembers)}
          <Field label="Due date" htmlFor={`${prefix}-due`}>
            <Input
              id={`${prefix}-due`}
              type="date"
              value={input.dueOn ?? ""}
              onChange={(e) =>
                setInput({ ...input, dueOn: e.target.value || null })
              }
            />
          </Field>
          <Field label="Priority" htmlFor={`${prefix}-priority`}>
            <Select
              disabled={disabled}
              value={input.priority}
              onValueChange={(value) =>
                setInput({ ...input, priority: value as WorkInput["priority"] })
              }
            >
              <SelectTrigger id={`${prefix}-priority`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["low", "normal", "high", "urgent"].map((p) => (
                  <SelectItem key={p} value={p}>
                    {/* The values are the database's; a person reads "High". */}
                    {p[0]!.toUpperCase() + p.slice(1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Status" htmlFor={`${prefix}-status`}>
            <Select
              disabled={disabled}
              value={input.status}
              onValueChange={(value) =>
                setInput({ ...input, status: value as TaskStatus })
              }
            >
              <SelectTrigger id={`${prefix}-status`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TASK_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {TASK_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label="Repeats"
            htmlFor={`${prefix}-recurrence`}
            hint={
              (input.recurrence ?? "none") === "none"
                ? undefined
                : "Finishing this creates the next one, dated from when this was due."
            }
          >
            <Select
              disabled={disabled}
              value={input.recurrence ?? "none"}
              onValueChange={(value) =>
                setInput({ ...input, recurrence: value as Recurrence })
              }
            >
              <SelectTrigger id={`${prefix}-recurrence`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RECURRENCES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {RECURRENCE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {!inDialog && (
          <Button type="submit" variant="primary" size="sm">
            {pending ? "Saving…" : "Save task"}
          </Button>
        )}
      </fieldset>
      {frozen && (
        <p className={cn("text-sm", inDialog && "px-6 pb-5")}>
          This sprint is completed; its tasks are preserved as recorded.
        </p>
      )}
      {task && canEdit && !frozen && (
        <Button
          className={cn(inDialog && "mx-6 mb-5")}
          type="button"
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              try {
                const r = await archiveTaskAction(
                  task.id,
                  task.revision,
                  !task.archived,
                );
                if (!r.ok) setError(r.error);
                else router.refresh();
              } catch {
                setError("Could not update the task.");
              }
            })
          }
        >
          {task.archived ? "Restore task" : "Archive task"}
        </Button>
      )}
      {!inDialog && error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
      {inDialog && (
        <DialogFooter>
          {error && (
            <p role="alert" className="text-danger mr-auto text-[13px]">
              {error}
            </p>
          )}
          <DialogClose asChild>
            <Button type="button" variant="subtle" size="sm" disabled={pending}>
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" variant="primary" size="sm" disabled={disabled}>
            {pending ? "Saving…" : "Save task"}
          </Button>
        </DialogFooter>
      )}
    </form>
  );
}
