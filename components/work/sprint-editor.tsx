"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSprintAction, transitionSprintAction } from "@/app/actions/work";
import type { Sprint } from "@/lib/db/work-management";
import type { SprintInput } from "@/lib/work";
import { Textarea } from "@/components/_ui/control";
import Field from "@/components/_ui/field";
import FormSection from "@/components/companies/new-company/form-section";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
export default function SprintEditor({
  sprint,
  teams,
  canEdit,
  teamId,
}: {
  sprint?: Sprint;
  teams: { id: number; name: string }[];
  canEdit: boolean;
  teamId?: number;
}) {
  const prefix = useId();
  const [input, setInput] = useState<SprintInput>(
    sprint ?? {
      teamId: teamId ?? teams[0]?.id ?? 0,
      name: "",
      goal: "",
      startsOn: "",
      endsOn: "",
    },
  );
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const router = useRouter();
  return (
    <div className="max-w-xl space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            try {
              const r = await saveSprintAction(
                input,
                sprint
                  ? { id: sprint.id, revision: sprint.revision }
                  : undefined,
              );
              if (r.ok) {
                router.push(`/sprints/${r.id}`);
                router.refresh();
              } else setError(r.error);
            } catch {
              setError("Could not save sprint.");
            }
          });
        }}
      >
        <fieldset
          disabled={!canEdit || pending || sprint?.status === "completed"}
          className="space-y-4"
        >
          <FormSection title="Sprint details" className="px-0 pt-0">
            <Field required label="Team" htmlFor={`${prefix}-team`}>
              <Select
                disabled={!!sprint || !canEdit || pending || !teams.length}
                required
                value={String(input.teamId)}
                onValueChange={(value) =>
                  setInput({ ...input, teamId: Number(value) })
                }
              >
                <SelectTrigger id={`${prefix}-team`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sprint && !teams.some((t) => t.id === sprint.teamId) && (
                    <SelectItem value={String(sprint.teamId)}>
                      {sprint.team}
                    </SelectItem>
                  )}
                  {!teams.length && (
                    <SelectItem value="0">Create a team first</SelectItem>
                  )}
                  {teams.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              required
              label="Sprint name"
              htmlFor={`${prefix}-sprint-name`}
            >
              <Input
                id={`${prefix}-sprint-name`}
                required
                maxLength={100}
                placeholder="Sprint name"
                value={input.name}
                onChange={(e) => setInput({ ...input, name: e.target.value })}
              />
            </Field>
            <Field label="Goal" htmlFor={`${prefix}-goal`}>
              <Textarea
                id={`${prefix}-goal`}
                maxLength={2000}
                rows={3}
                placeholder="What should this sprint achieve?"
                value={input.goal}
                onChange={(e) => setInput({ ...input, goal: e.target.value })}
              />
            </Field>
          </FormSection>
          <FormSection title="Schedule" className="px-0 pt-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field required label="Start date" htmlFor={`${prefix}-start`}>
                <Input
                  id={`${prefix}-start`}
                  required
                  type="date"
                  value={input.startsOn}
                  onChange={(e) =>
                    setInput({ ...input, startsOn: e.target.value })
                  }
                />
              </Field>
              <Field required label="End date" htmlFor={`${prefix}-end`}>
                <Input
                  id={`${prefix}-end`}
                  required
                  type="date"
                  min={input.startsOn}
                  value={input.endsOn}
                  onChange={(e) =>
                    setInput({ ...input, endsOn: e.target.value })
                  }
                />
              </Field>
            </div>
          </FormSection>
          <Button
            size="sm"
            variant="primary"
            type="submit"
            disabled={!input.teamId}
          >
            {pending ? "Saving…" : "Save sprint"}
          </Button>
        </fieldset>
      </form>
      {sprint && canEdit && sprint.status !== "completed" && (
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              try {
                const r = await transitionSprintAction(
                  sprint.id,
                  sprint.revision,
                  sprint.status === "planned" ? "active" : "completed",
                );
                if (!r.ok) setError(r.error);
                else router.refresh();
              } catch {
                setError("Could not update sprint.");
              }
            })
          }
        >
          {sprint.status === "planned" ? "Start sprint" : "Complete sprint"}
        </Button>
      )}
      <p className="caption-style text-subtle">
        One active sprint per team. Finish tasks or move them to the backlog
        before completing a sprint. Completed sprints preserve their final
        scope.
      </p>
      {error && (
        <p role="alert" className="caption-style text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
