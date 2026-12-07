"use client";
import { useId, useState, useTransition } from "react";
import Field from "@/components/_ui/field";
import FormSection from "@/components/companies/new-company/form-section";
import Button from "@/components/_ui/button";
import { Input } from "@/components/_ui/input";
import {
  saveWorkspaceSettingsAction,
  renameTeamAction,
} from "@/app/actions/settings";
import type { WorkspaceSettings } from "@/lib/db/workspace-settings";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
export function WorkspaceForm({
  settings,
  canEdit,
  timezones,
}: {
  settings: WorkspaceSettings;
  canEdit: boolean;
  timezones: string[];
}) {
  const prefix = useId();
  const [input, setInput] = useState(settings);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");
  return (
    <form
      className="max-w-xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await saveWorkspaceSettingsAction(input);
            setMessage(r.ok ? "Saved." : r.error);
          } catch {
            setMessage("Could not save settings.");
          }
        });
      }}
    >
      <fieldset disabled={!canEdit || pending} className="space-y-4">
        <FormSection title="Workspace" className="px-0 pt-0">
          <Field
            required
            label="Workspace name"
            htmlFor={`${prefix}-workspace-name`}
          >
            <Input
              id={`${prefix}-workspace-name`}
              value={input.name}
              maxLength={200}
              required
              onChange={(e) => setInput({ ...input, name: e.target.value })}
            />
          </Field>
        </FormSection>
        <FormSection title="Regional preferences" className="px-0 pt-0">
          <Field
            required
            label="Time zone"
            htmlFor={`${prefix}-time-zone`}
            hint="Used for task due-date alerts and reminders."
          >
            <Select
              value={input.timezone}
              required
              disabled={!canEdit || pending}
              onValueChange={(timezone) => setInput({ ...input, timezone })}
            >
              <SelectTrigger
                id={`${prefix}-time-zone`}
                aria-describedby={`${prefix}-time-zone-hint`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {timezones.map((timezone) => (
                  <SelectItem key={timezone} value={timezone}>
                    {timezone.replaceAll("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Week starts on" htmlFor={`${prefix}-week-starts-on`}>
            <Select
              value={String(input.weekStartsOn)}
              onValueChange={(value) =>
                setInput({ ...input, weekStartsOn: Number(value) })
              }
              disabled={!canEdit || pending}
            >
              <SelectTrigger id={`${prefix}-week-starts-on`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[
                  "Sunday",
                  "Monday",
                  "Tuesday",
                  "Wednesday",
                  "Thursday",
                  "Friday",
                  "Saturday",
                ].map((day, i) => (
                  <SelectItem key={day} value={String(i)}>
                    {day}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </FormSection>
        <Button type="submit" variant="primary" size="sm">
          {pending ? "Saving…" : "Save settings"}
        </Button>
      </fieldset>
      <p className="text-subtle text-[13px]">
        Workspace address: {settings.slug}. This address remains stable when you
        rename the workspace.
      </p>
      {!canEdit && (
        <p className="text-subtle text-[13px]">
          Only owners and admins in a writable workspace can edit settings.
        </p>
      )}
      {message && (
        <p role="status" className="text-[13px]">
          {message}
        </p>
      )}
    </form>
  );
}
export function TeamRename({
  team,
}: {
  team: { id: number; name: string; revision: number };
}) {
  const prefix = useId();
  const [name, setName] = useState(team.name);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <form
      className="max-w-xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            const r = await renameTeamAction(team.id, name, team.revision);
            setError(r.ok ? "Saved." : r.error);
          } catch {
            setError("Could not save.");
          }
        });
      }}
    >
      <Field label="Team name" htmlFor={`${prefix}-team-name`} required>
        <Input
          id={`${prefix}-team-name`}
          required
          disabled={pending}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : "Rename"}
      </Button>
      <span role="status" className="caption-style block">
        {error}
      </span>
    </form>
  );
}
