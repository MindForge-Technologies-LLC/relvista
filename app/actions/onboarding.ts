"use server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { currentDbUser } from "@/lib/auth/context";
import {
  updateWorkspaceSettings,
  workspaceSettings,
} from "@/lib/db/workspace-settings";
import { isGoal, isRole } from "@/lib/onboarding";
import { text } from "@/lib/validation";

type Result = { ok: true } | { ok: false; error: string };

/**
 * Merge into `publicMetadata.onboarding` on the Clerk user.
 *
 * Clerk deep-merges `updateUserMetadata`, so writing one field leaves the
 * others (and any unrelated metadata) alone. Server-only: `publicMetadata`
 * cannot be written from the browser.
 */
async function writeOnboarding(patch: Record<string, string | null>) {
  const { userId } = await auth();
  if (!userId) return false;
  const client = await clerkClient();
  await client.users.updateUserMetadata(userId, {
    publicMetadata: { onboarding: patch },
  });
  return true;
}

/**
 * Step 1, owners and admins: name the workspace and set its time zone from
 * the browser. Goes through `updateWorkspaceSettings`, the same validated,
 * audited, revision-checked path as the settings screen — the welcome flow
 * gets no write the settings page does not have.
 */
export async function saveWelcomeWorkspaceAction(
  name: string,
  timezone: string,
): Promise<Result> {
  const gate = await writeContext(true);
  if (!gate.ok) return gate;
  if (!text(name, 200, true))
    return { ok: false, error: "Give the workspace a name of up to 200 characters." };
  try {
    const current = await workspaceSettings(gate.context.org.id);
    if (!current) return { ok: false, error: "Could not load this workspace." };
    const result = await updateWorkspaceSettings(
      gate.context.org.id,
      gate.context.user.id,
      {
        ...current,
        name: name.trim(),
        // An unknown zone keeps the current one rather than failing the step.
        timezone: text(timezone, 100, true) ? timezone : current.timezone,
      },
    );
    if (!result.ok && /time zone/i.test(result.error))
      return updateWorkspaceSettings(gate.context.org.id, gate.context.user.id, {
        ...current,
        name: name.trim(),
      });
    return result;
  } catch {
    return { ok: false, error: "Could not save the workspace name." };
  }
}

/** The last step: record that this person has been through the flow. */
export async function completeOnboardingAction(
  goal: string | null,
  role: string | null,
): Promise<Result> {
  const user = await currentDbUser();
  if (!user) return { ok: false, error: "You are not signed in." };
  try {
    await writeOnboarding({
      completedAt: new Date().toISOString(),
      goal: isGoal(goal) ? goal : null,
      role: isRole(role) ? role : null,
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not finish onboarding. Try again." };
  }
}

/** Hide the getting-started checklist for this person. */
export async function dismissChecklistAction(): Promise<Result> {
  try {
    if (!(await writeOnboarding({ checklistDismissedAt: new Date().toISOString() })))
      return { ok: false, error: "You are not signed in." };
    refresh();
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not hide the checklist." };
  }
}

/** From Help: walk through the welcome flow and the checklist again. */
export async function restartOnboardingAction(): Promise<Result> {
  try {
    if (!(await writeOnboarding({ completedAt: null, checklistDismissedAt: null })))
      return { ok: false, error: "You are not signed in." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not restart onboarding." };
  }
}
