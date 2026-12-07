"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import {
  updateWorkspaceSettings,
  renameTeam,
  type WorkspaceSettings,
} from "@/lib/db/workspace-settings";
import { id, text } from "@/lib/validation";
export async function saveWorkspaceSettingsAction(input: WorkspaceSettings) {
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  if (
    !input ||
    !text(input.name, 200, true) ||
    !text(input.timezone, 100, true) ||
    !id(input.revision) ||
    !Number.isInteger(input.weekStartsOn) ||
    input.weekStartsOn < 0 ||
    input.weekStartsOn > 6
  )
    return {
      ok: false as const,
      error: "Check the workspace name, time zone and first day of the week.",
    };
  try {
    const result = await updateWorkspaceSettings(
      gate.context.org.id,
      gate.context.user.id,
      input,
    );
    if (result.ok) refresh();
    return result;
  } catch {
    return { ok: false as const, error: "Could not save settings." };
  }
}
export async function renameTeamAction(
  teamId: number,
  name: string,
  revision: number,
) {
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  if (!id(teamId) || !id(revision) || !text(name, 80, true))
    return { ok: false as const, error: "Use a team name of 1–80 characters." };
  try {
    const result = await renameTeam(
      gate.context.org.id,
      gate.context.user.id,
      teamId,
      name,
      revision,
    );
    if (result.ok) refresh();
    return result;
  } catch {
    return { ok: false as const, error: "Could not rename the team." };
  }
}
