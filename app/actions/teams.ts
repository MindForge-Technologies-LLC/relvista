"use server";
import { planRefusal } from "@/lib/auth/plan";

import { billingWriteError } from "@/lib/db/billing";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { listMembers } from "@/lib/db/org";
import {
  addTeamMember,
  archiveTeam,
  createTeam,
  removeTeamMember,
} from "@/lib/db/teams";

/**
 * Teams, from the outside.
 *
 * Every one of these is a POST route anybody can reach, so the session is
 * resolved here and the organisation comes from it — never from the caller.
 *
 * ## Who may
 *
 * Owners and admins. Changing who is on a team changes what the whole
 * organisation sees in its sidebar and its reporting, which is a shared
 * change rather than a personal one — the same bar `createPipelineAction`
 * sets, for the same reason.
 *
 * ## The person being added is checked against membership
 *
 * A foreign key to `users` is satisfied by anybody in the product, not by a
 * colleague, so the id is resolved against this organisation's members
 * before it is used. The data layer checks it again; this is the layer that
 * can say something useful about why.
 */

export type TeamResult = { ok: true } | { ok: false; error: string };
export type CreateTeamResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

async function admin() {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (context.org.role !== "owner" && context.org.role !== "admin") {
    return {
      ok: false as const,
      error: "Only owners and admins can change teams.",
    };
  }
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false as const, error: billingError };
  return { ok: true as const, context };
}

/** An id off the wire is a number from a stranger until it is checked. */
function idFrom(value: unknown) {
  const id = Math.floor(Number(value));
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function createTeamAction(
  name: string,
): Promise<CreateTeamResult> {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("teams");
  if (refused) return refused;
  const gate = await admin();
  if (!gate.ok) return gate;

  const trimmed = String(name ?? "").trim();
  // Matches the column's CHECK, so the message is about the name rather
  // than a constraint violation nobody can act on.
  if (trimmed.length < 1 || trimmed.length > 80) {
    return { ok: false, error: "Give the team a name, up to 80 characters." };
  }

  try {
    const { slug } = await createTeam(
      gate.context.org.id,
      gate.context.user.id,
      trimmed,
    );
    refresh();
    return { ok: true, slug };
  } catch {
    return {
      ok: false,
      error: "Could not create that team. Please try again.",
    };
  }
}

export async function addTeamMemberAction(
  teamId: number,
  userId: number,
): Promise<TeamResult> {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("teams");
  if (refused) return refused;
  const gate = await admin();
  if (!gate.ok) return gate;

  const team = idFrom(teamId);
  const user = idFrom(userId);
  if (team === null || user === null)
    return { ok: false, error: "That is not a person." };

  const members = await listMembers(gate.context.org.id);
  if (!members.some((member) => member.id === user)) {
    return { ok: false, error: "That person is not in this workspace." };
  }

  const added = await addTeamMember(
    gate.context.org.id,
    team,
    user,
    gate.context.user.id,
  );
  // Another tenant's team id lands here too, and deliberately gets the same
  // answer: which teams exist elsewhere is not this caller's business.
  if (!added) return { ok: false, error: "That team is no longer available." };

  refresh();
  return { ok: true };
}

export async function removeTeamMemberAction(
  teamId: number,
  userId: number,
): Promise<TeamResult> {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("teams");
  if (refused) return refused;
  const gate = await admin();
  if (!gate.ok) return gate;

  const team = idFrom(teamId);
  const user = idFrom(userId);
  if (team === null || user === null)
    return { ok: false, error: "That is not a person." };

  await removeTeamMember(gate.context.org.id, team, user, gate.context.user.id);
  // Not an error when they were not on it: the caller wanted them off, and
  // they are off.
  refresh();
  return { ok: true };
}

export async function archiveTeamAction(teamId: number): Promise<TeamResult> {
  const gate = await admin();
  if (!gate.ok) return gate;

  const team = idFrom(teamId);
  if (team === null) return { ok: false, error: "That team is not available." };

  const archived = await archiveTeam(
    gate.context.org.id,
    team,
    gate.context.user.id,
  );
  if (archived === "not-found")
    return { ok: false, error: "That team is no longer available." };
  if (archived === "active-sprint")
    return {
      ok: false,
      error:
        "This team has a sprint in progress. Complete it, or move its tasks to the backlog, before archiving the team.",
    };

  refresh();
  return { ok: true };
}
