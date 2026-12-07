"use client";

import { useId, useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  changeAutomationAction,
  createAutomationAction,
} from "@/app/actions/automations";
import {
  ACTIONS,
  RECIPIENTS,
  TRIGGERS,
  type ActionType,
  type Automation,
  type Recipient,
  type TriggerType,
} from "@/lib/automation-labels";

/**
 * Settings → Automations: one trigger, one action per rule. The form says in
 * a sentence what the rule will do before it is saved, because "when a deal
 * enters Proposal, create a task for the deal's owner due in 2 days" is the
 * thing a person checks, not five dropdowns.
 */

function describe(a: {
  triggerType: TriggerType;
  stage?: string | null;
  actionType: ActionType;
  recipient: Recipient;
  person?: string | null;
  taskTitle?: string | null;
  taskDueDays?: number | null;
}) {
  const when =
    a.triggerType === "deal_stage_entered"
      ? `When a deal enters ${a.stage ?? "a stage"}`
      : `When ${TRIGGERS[a.triggerType].toLowerCase().replace(/^an? /, (m) => m)}`;
  const who =
    a.recipient === "specific_user"
      ? (a.person ?? "a specific person")
      : RECIPIENTS[a.recipient].toLowerCase();
  const then =
    a.actionType === "create_task"
      ? `create the task “${a.taskTitle || "…"}” for ${who}, due ${a.taskDueDays ? `in ${a.taskDueDays} day${a.taskDueDays === 1 ? "" : "s"}` : "the same day"}`
      : a.actionType === "notify"
        ? `notify ${who} in the app`
        : `email ${who}`;
  return `${when}, ${then}.`;
}

export default function Automations({
  automations,
  stages,
  members,
  runs,
  canEdit,
}: {
  automations: Automation[];
  stages: { id: number; label: string }[];
  members: { id: number; name: string }[];
  runs: {
    id: string;
    automation: string;
    outcome: string;
    detail: string;
    at: string;
    entity_type: string;
    entity_id: string;
  }[];
  canEdit: boolean;
}) {
  const prefix = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    triggerType: "deal_stage_entered" as TriggerType,
    triggerStageId: stages[0] ? String(stages[0].id) : "",
    actionType: "create_task" as ActionType,
    recipient: "record_owner" as Recipient,
    recipientUserId: members[0] ? String(members[0].id) : "",
    taskTitle: "Follow up on {{name}}",
    taskDueDays: "2",
    message: "{{name}} needs your attention.",
  });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const stageLabel = (id: string) =>
    stages.find((s) => String(s.id) === id)?.label ?? null;
  const personLabel = (id: string) =>
    members.find((m) => String(m.id) === id)?.name ?? null;

  function act(
    task: () => Promise<{ ok: boolean; error?: string }>,
    after?: () => void,
  ) {
    setError("");
    start(async () => {
      try {
        const r = await task();
        if (!r.ok) setError(r.error ?? "Could not save.");
        else after?.();
      } catch {
        setError("Request interrupted. Reload before retrying.");
      }
    });
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-[15px] font-medium">Your automations</h2>
        {automations.length === 0 && (
          <p className="text-subtle text-[13px]">
            None yet. An automation watches for one kind of change and does one
            thing about it.
          </p>
        )}
        <ul className="divide-border border-border divide-y rounded-lg border">
          {automations.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium">
                  {a.name}
                  {!a.enabled && (
                    <span className="text-subtle font-normal"> · off</span>
                  )}
                </p>
                <p className="text-subtle text-[13px]">
                  {describe({
                    triggerType: a.triggerType,
                    stage: a.triggerStageName,
                    actionType: a.actionType,
                    recipient: a.recipient,
                    person: a.recipientUserId
                      ? personLabel(String(a.recipientUserId))
                      : null,
                    taskTitle: a.taskTitle,
                    taskDueDays: a.taskDueDays,
                  })}
                </p>
                <p className="text-subtle text-[12px]">
                  Ran {a.runs} time{a.runs === 1 ? "" : "s"}
                  {a.lastRunAt
                    ? ` · last ${a.lastRunAt.slice(0, 16).replace("T", " ")} UTC`
                    : ""}
                </p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      act(() =>
                        changeAutomationAction(
                          a.id,
                          a.revision,
                          a.enabled ? "disable" : "enable",
                        ),
                      )
                    }
                  >
                    {a.enabled ? "Turn off" : "Turn on"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      act(() =>
                        changeAutomationAction(a.id, a.revision, "archive"),
                      )
                    }
                  >
                    Delete
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {canEdit && (
        <section className="space-y-3">
          <h2 className="text-[15px] font-medium">New automation</h2>
          <form
            className="border-border space-y-4 rounded-lg border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              act(
                () =>
                  createAutomationAction({
                    ...form,
                    triggerStageId: Number(form.triggerStageId) || null,
                    recipientUserId: Number(form.recipientUserId) || null,
                    taskDueDays: Number(form.taskDueDays),
                  }),
                () => set({ name: "" }),
              );
            }}
          >
            <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor={`${prefix}-name`}>
                <Input
                  id={`${prefix}-name`}
                  value={form.name}
                  maxLength={100}
                  required
                  onChange={(e) => set({ name: e.target.value })}
                  placeholder="e.g. Proposal follow-up"
                />
              </Field>
              <Field label="When" htmlFor={`${prefix}-trigger`}>
                <Select
                  value={form.triggerType}
                  onValueChange={(v) => set({ triggerType: v as TriggerType })}
                >
                  <SelectTrigger id={`${prefix}-trigger`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(TRIGGERS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {form.triggerType === "deal_stage_entered" && (
                <Field label="Stage" htmlFor={`${prefix}-stage`}>
                  <Select
                    value={form.triggerStageId}
                    onValueChange={(v) => set({ triggerStageId: v })}
                  >
                    <SelectTrigger id={`${prefix}-stage`}>
                      <SelectValue placeholder="Choose a stage" />
                    </SelectTrigger>
                    <SelectContent>
                      {stages.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field label="Do" htmlFor={`${prefix}-action`}>
                <Select
                  value={form.actionType}
                  onValueChange={(v) => set({ actionType: v as ActionType })}
                >
                  <SelectTrigger id={`${prefix}-action`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(ACTIONS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="For" htmlFor={`${prefix}-recipient`}>
                <Select
                  value={form.recipient}
                  onValueChange={(v) => set({ recipient: v as Recipient })}
                >
                  <SelectTrigger id={`${prefix}-recipient`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(RECIPIENTS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {form.recipient === "specific_user" && (
                <Field label="Person" htmlFor={`${prefix}-person`}>
                  <Select
                    value={form.recipientUserId}
                    onValueChange={(v) => set({ recipientUserId: v })}
                  >
                    <SelectTrigger id={`${prefix}-person`}>
                      <SelectValue placeholder="Choose a person" />
                    </SelectTrigger>
                    <SelectContent>
                      {members.map((m) => (
                        <SelectItem key={m.id} value={String(m.id)}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              {form.actionType === "create_task" ? (
                <>
                  <Field label="Task title" htmlFor={`${prefix}-title`}>
                    <Input
                      id={`${prefix}-title`}
                      value={form.taskTitle}
                      maxLength={200}
                      onChange={(e) => set({ taskTitle: e.target.value })}
                    />
                  </Field>
                  <Field label="Due in (days)" htmlFor={`${prefix}-due`}>
                    <Input
                      id={`${prefix}-due`}
                      inputMode="numeric"
                      value={form.taskDueDays}
                      onChange={(e) => set({ taskDueDays: e.target.value })}
                    />
                  </Field>
                </>
              ) : (
                <Field label="Message" htmlFor={`${prefix}-message`}>
                  <Input
                    id={`${prefix}-message`}
                    value={form.message}
                    maxLength={500}
                    onChange={(e) => set({ message: e.target.value })}
                  />
                </Field>
              )}
            </fieldset>
            <p className="text-subtle text-[13px]">
              {describe({
                triggerType: form.triggerType,
                stage: stageLabel(form.triggerStageId),
                actionType: form.actionType,
                recipient: form.recipient,
                person: personLabel(form.recipientUserId),
                taskTitle: form.taskTitle,
                taskDueDays: Number(form.taskDueDays) || 0,
              })}{" "}
              <span>
                Write {"{{name}}"} to insert the record’s name. Rules run within
                15 minutes of the change.
              </span>
            </p>
            <div className="flex items-center gap-3">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={pending || !form.name.trim()}
              >
                Create automation
              </Button>
              {error && (
                <p role="alert" className="text-danger text-[13px]">
                  {error}
                </p>
              )}
            </div>
          </form>
        </section>
      )}
      {!canEdit && error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}

      <section className="space-y-3">
        <h2 className="text-[15px] font-medium">Recent runs</h2>
        {runs.length === 0 ? (
          <p className="text-subtle text-[13px]">Nothing has run yet.</p>
        ) : (
          <ul className="text-[13px]">
            {runs.map((r) => (
              <li
                key={r.id}
                className="border-border flex flex-wrap gap-x-3 border-b py-1.5"
              >
                <span className="text-subtle tabular-nums">
                  {r.at.slice(0, 16)}
                </span>
                <span>{r.automation}</span>
                <span className="text-subtle">
                  {r.entity_type.replace(/s$/, "")} #{r.entity_id}
                </span>
                <span className={r.outcome === "done" ? "" : "text-subtle"}>
                  {r.outcome === "done" ? "done" : `skipped — ${r.detail}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
