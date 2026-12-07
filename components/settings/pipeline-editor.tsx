"use client";
import { useId, useState, useTransition } from "react";
import { savePipelineSettingsAction } from "@/app/actions/pipeline-settings";
import type {
  PipelineSettings,
  StageSettings,
} from "@/lib/db/pipeline-settings";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import FormChoice from "@/components/_common/form-choice";
export default function PipelineEditor({
  pipeline,
  canEdit,
}: {
  pipeline: PipelineSettings;
  canEdit: boolean;
}) {
  const [input, setInput] = useState(pipeline),
    [error, setError] = useState(""),
    [pending, start] = useTransition();
  const prefix = useId();
  function patch(index: number, value: Partial<StageSettings>) {
    setInput({
      ...input,
      stages: input.stages.map((s, i) =>
        i === index ? { ...s, ...value } : s,
      ),
    });
  }
  return (
    <form
      className="border-border space-y-4 rounded-xl border p-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await savePipelineSettingsAction(input);
            setError(r.ok ? "Saved." : r.error);
          } catch {
            setError("Could not save pipeline.");
          }
        });
      }}
    >
      <fieldset disabled={pending || !canEdit} className="space-y-4">
        <Field label="Pipeline name" htmlFor={`${prefix}-name`}>
          <Input
            id={`${prefix}-name`}
            maxLength={100}
            required
            value={input.name}
            onChange={(e) => setInput({ ...input, name: e.target.value })}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormChoice
            label="Default pipeline"
            disabled={pending || !canEdit}
            value={String(input.isDefault)}
            onChange={(v) => setInput({ ...input, isDefault: v === "true" })}
            options={[
              { value: "true", label: "Default" },
              { value: "false", label: "Additional pipeline" },
            ]}
          />
          <FormChoice
            label="Visibility"
            disabled={pending || !canEdit}
            value={String(input.archived)}
            onChange={(v) => setInput({ ...input, archived: v === "true" })}
            options={[
              { value: "false", label: "Active" },
              { value: "true", label: "Archived" },
            ]}
          />
        </div>
        {input.stages.map((s, i) => (
          <div
            key={s.id || `new-${i}`}
            className="border-border grid items-end gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Field label="Stage" htmlFor={`${prefix}-stage-${i}`}>
              <Input
                id={`${prefix}-stage-${i}`}
                required
                value={s.name}
                maxLength={100}
                onChange={(e) => patch(i, { name: e.target.value })}
              />
            </Field>
            <Field
              label="Default probability (%)"
              htmlFor={`${prefix}-prob-${i}`}
            >
              <Input
                id={`${prefix}-prob-${i}`}
                type="number"
                min={0}
                max={100}
                value={s.probability}
                onChange={(e) =>
                  patch(i, { probability: Number(e.target.value) })
                }
              />
            </Field>
            <FormChoice
              label="Outcome"
              disabled={pending || !canEdit}
              value={s.outcome}
              onChange={(v) =>
                patch(i, { outcome: v as StageSettings["outcome"] })
              }
              options={["open", "won", "lost"].map((v) => ({
                value: v,
                label: v,
              }))}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="subtle"
                disabled={i === 0}
                onClick={() => {
                  const stages = [...input.stages];
                  [stages[i - 1], stages[i]] = [stages[i], stages[i - 1]];
                  setInput({ ...input, stages });
                }}
              >
                Move up
              </Button>
              <Button
                type="button"
                size="sm"
                variant="subtle"
                onClick={() => patch(i, { archived: !s.archived })}
              >
                {s.archived ? "Restore" : "Archive"}
              </Button>
            </div>
          </div>
        ))}
        <p className="text-subtle text-sm">
          Probability changes apply to future stage moves. Existing deal
          overrides and recorded stage names remain intact.
        </p>
        <div className="flex gap-3">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              setInput({
                ...input,
                stages: [
                  ...input.stages,
                  {
                    id: 0,
                    revision: 1,
                    name: "New stage",
                    probability: 10,
                    outcome: "open",
                    archived: false,
                  },
                ],
              })
            }
          >
            Add stage
          </Button>
          <Button type="submit" size="sm" variant="primary">
            {pending ? "Saving…" : "Save pipeline"}
          </Button>
        </div>
      </fieldset>
      {error && (
        <p role="status" className="text-sm">
          {error}
        </p>
      )}
    </form>
  );
}
