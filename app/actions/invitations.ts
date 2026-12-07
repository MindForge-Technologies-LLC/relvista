"use server";

import { consumeActionQuota } from "@/lib/db/action-rate-limit";
import { billingWriteError, editorSeatError } from "@/lib/db/billing";

import { refresh } from "next/cache";
import { after } from "next/server";
import { deliverWorkspace } from "@/lib/db/delivery";
import { operationalError } from "@/lib/operational-error";
import { currentDbUser, requireContext } from "@/lib/auth/context";
import { syncSeats } from "@/lib/stripe-seats";
import { rememberWorkspace } from "@/lib/auth/workspace";
import {
  acceptInvitation,
  announceJoin,
  createInvitation,
  isInvitableRole,
  revokeInvitation,
  type Invitation,
} from "@/lib/db/invitations";

/**
 * Inviting somebody, withdrawing the offer, and redeeming one.
 *
 * ## Who may invite
 *
 * Owners and admins, the same bar as changing a pipeline. A member can add
 * companies and deals; handing out access to the whole workspace is a
 * different kind of decision, and 'admin' exists precisely so it does not
 * have to be the owner every time.
 *
 * ## The link is returned once and never again
 *
 * Only a hash of the token is stored, so this is the one moment the URL can
 * be shown. The action hands back the path rather than an absolute URL: the
 * browser knows which origin it is on, and a server-side guess would need a
 * configured base URL that is wrong on every preview deployment.
 */

export type InviteResult =
  | { ok: true; path: string; invitation: Invitation }
  | { ok: false; error: string };

/*
 * Deliberately loose, and not the authority.
 *
 * An email regex that tries to implement RFC 5322 rejects real addresses;
 * the column's CHECK and the eventual delivery are the real tests. This only
 * catches the typo worth catching before a link is minted for it.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function createInvitationAction(
  emailInput: string,
  roleInput: string,
): Promise<InviteResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role !== "owner" && context.org.role !== "admin") {
    return { ok: false, error: "Only owners and admins can invite people." };
  }

  const email = String(emailInput ?? "")
    .trim()
    .toLowerCase();
  if (!EMAIL.test(email) || email.length > 320) {
    return { ok: false, error: "That does not look like an email address." };
  }

  if (!isInvitableRole(roleInput)) {
    // 'owner' lands here too, which is the point: ownership is transferred
    // deliberately, never handed out by a link that can be forwarded.
    return { ok: false, error: "Pick a role of admin, member or viewer." };
  }

  // Free allows a fixed number of editors; viewers always fit.
  if (roleInput !== "viewer") {
    const seatError = await editorSeatError(context.org.id);
    if (seatError) return { ok: false, error: seatError };
  }

  if (!(await consumeActionQuota(context.org.id, context.user.id, "invite")))
    return {
      ok: false,
      error: "Too many invitations. Try again in one minute.",
    };

  try {
    const result = await createInvitation(
      context.org.id,
      context.user.id,
      email,
      roleInput,
    );

    if (!result.ok) {
      return {
        ok: false,
        error:
          result.reason === "already-a-member"
            ? "That person is already in this workspace."
            : "There is already a live invitation for that address. Revoke it first.",
      };
    }

    refresh();
    // Send the invitation now rather than at the next 15-minute run: a
    // person waiting for an invite thinks it is broken after a minute. The
    // scheduler still retries anything this misses.
    const orgId = context.org.id;
    after(async () => {
      try {
        await deliverWorkspace(orgId);
      } catch (error) {
        operationalError("invitation_immediate_send_failed", error);
      }
    });
    return {
      ok: true,
      path: `/join/${result.token}`,
      invitation: result.invitation,
    };
  } catch {
    return {
      ok: false,
      error: "Could not create that invitation. Please try again.",
    };
  }
}

export async function revokeInvitationAction(
  invitationId: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  if (context.org.role !== "owner" && context.org.role !== "admin") {
    return {
      ok: false,
      error: "Only owners and admins can manage invitations.",
    };
  }

  const id = Math.floor(Number(invitationId));
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: "That invitation is not available." };
  }

  const revoked = await revokeInvitation(context.org.id, context.user.id, id);
  if (!revoked) {
    return {
      ok: false,
      error: "That invitation has already been used or withdrawn.",
    };
  }

  refresh();
  return { ok: true };
}

/**
 * Redeeming an invitation.
 *
 * `currentDbUser` rather than `requireContext`: the whole point is that this
 * person may belong to no organisation yet, and `requireContext` would
 * return null for exactly the people this exists to serve.
 *
 * It is an action rather than something the join page does while rendering,
 * because joining a workspace is a state change and a GET should not make
 * one — a link preview fetcher or a prefetch would otherwise accept the
 * invitation on the recipient's behalf before they had read the page.
 */
export type AcceptActionResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

const REFUSED: Record<string, string> = {
  missing: "That invitation link is not valid.",
  accepted: "That invitation has already been used.",
  revoked: "That invitation was withdrawn.",
  expired: "That invitation has expired. Ask for a new one.",
  "wrong-email":
    "That invitation was sent to a different address. Sign in with the address it was sent to.",
};

export async function acceptInvitationAction(
  token: string,
): Promise<AcceptActionResult> {
  const user = await currentDbUser();
  if (!user) return { ok: false, error: "Sign in to accept this invitation." };

  const clean = String(token ?? "").trim();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    return { ok: false, error: REFUSED.missing! };
  }

  const result = await acceptInvitation(clean, user.id);
  if (result.status !== "ok") {
    return { ok: false, error: REFUSED[result.status] ?? REFUSED.missing! };
  }

  /*
   * Announced after the membership exists, and from here rather than inside
   * the definer function — the new member's own membership is what gives
   * this write a scope the tenant policy will accept.
   */
  await announceJoin(result.orgId, user.id, user.name);

  /*
   * One more seat, on the same best-effort terms as removal: somebody who
   * accepted an invitation is in, whatever Stripe has to say this second.
   */
  await syncSeats(result.orgId);

  await rememberWorkspace(result.slug);

  refresh();
  return { ok: true, slug: result.slug };
}
