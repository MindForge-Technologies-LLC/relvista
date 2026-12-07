"use server";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { changeMemberRole, memberRole, removeMember } from "@/lib/db/org";
import { syncSeats } from "@/lib/stripe-seats";
import { editorSeatError } from "@/lib/db/billing";

/**
 * Managing the people already in a workspace.
 *
 * Inviting somebody was the missing half; this is the other one. A workspace
 * where roles can be handed out but never corrected means the first mistake
 * — an admin who should have been a viewer — is permanent, and the usual
 * workaround is to make everybody an admin.
 *
 * ## Three rules, and why each exists
 *
 * **An admin may not touch an owner.** Otherwise 'admin' is not a lesser
 * role at all: an admin could demote the owner, promote themselves, and the
 * distinction the schema has drawn since 0001 would be decoration.
 *
 * **Only an owner may create an owner.** Promotion to owner is a transfer of
 * billing and deletion rights. An admin handing it to an account they
 * control is the same escalation by a longer route.
 *
 * **Nobody may act on themselves here.** Not a safety rule so much as a
 * clarity one: an admin removing their own access mid-session leaves them
 * looking at a screen they can no longer load, and an owner demoting
 * themselves by accident is a support ticket. Handing ownership over is
 * still possible — promote the other person first, then they demote you.
 *
 * The one rule not written here is that an organisation must keep an owner.
 * A trigger has enforced that since 0001, and it stays the only copy: it is
 * the one that holds when two admins click at the same moment.
 */

export type MemberActionResult = { ok: true } | { ok: false; error: string };

const ROLES = new Set(["owner", "admin", "member", "viewer"]);

type Guarded =
  | { ok: true; orgId: number; actorId: number; targetId: number }
  | { ok: false; error: string };

async function guard(targetInput: number): Promise<Guarded> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const actorRole = context.org.role;
  if (actorRole !== "owner" && actorRole !== "admin") {
    return { ok: false, error: "Only owners and admins can manage people." };
  }

  const targetId = Math.floor(Number(targetInput));
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return { ok: false, error: "That person is not in this workspace." };
  }

  if (targetId === context.user.id) {
    return { ok: false, error: "You cannot change your own access." };
  }

  const targetRole = await memberRole(context.org.id, targetId);
  if (targetRole === null) {
    return { ok: false, error: "That person is not in this workspace." };
  }

  if (actorRole === "admin" && targetRole === "owner") {
    return { ok: false, error: "Only an owner can change another owner." };
  }

  return {
    ok: true,
    orgId: context.org.id,
    actorId: context.user.id,
    targetId,
  };
}

export async function changeMemberRoleAction(
  userId: number,
  role: string,
): Promise<MemberActionResult> {
  if (!ROLES.has(role)) return { ok: false, error: "That is not a role." };

  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  if (role === "owner" && context.org.role !== "owner") {
    return {
      ok: false,
      error: "Only an owner can make somebody else an owner.",
    };
  }

  const allowed = await guard(userId);
  if (!allowed.ok) return allowed;

  /*
   * Making a viewer into an editor takes a seat, which Free has a fixed
   * number of. Every other change (to viewer, or between editing roles) is
   * always allowed — it is how a team gets back under the limit.
   */
  if (role !== "viewer") {
    if ((await memberRole(allowed.orgId, allowed.targetId)) === "viewer") {
      const seatError = await editorSeatError(allowed.orgId);
      if (seatError) return { ok: false, error: seatError };
    }
  }

  const result = await changeMemberRole(
    allowed.orgId,
    allowed.actorId,
    allowed.targetId,
    role as "owner" | "admin" | "member" | "viewer",
  );

  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "last-owner"
          ? "This workspace needs at least one owner."
          : "That person is not in this workspace.",
    };
  }

  await syncSeats(allowed.orgId);
  refresh();
  return { ok: true };
}

export async function removeMemberAction(
  userId: number,
): Promise<MemberActionResult> {
  const allowed = await guard(userId);
  if (!allowed.ok) return allowed;

  const result = await removeMember(
    allowed.orgId,
    allowed.actorId,
    allowed.targetId,
  );

  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "last-owner"
          ? "This workspace needs at least one owner."
          : "That person is not in this workspace.",
    };
  }

  /*
   * One fewer seat. Best effort and never blocking: losing access is an
   * access-control decision and must not wait on a payment provider, so a
   * Stripe outage leaves the bill briefly wrong rather than leaving a
   * departed colleague able to read the pipeline.
   */
  await syncSeats(allowed.orgId);

  refresh();
  return { ok: true };
}
