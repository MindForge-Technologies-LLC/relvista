"use server";

import { requireContext } from "@/lib/auth/context";
import { personProfile, type PersonProfile } from "@/lib/db/people";

/**
 * Reading one colleague's profile.
 *
 * ## Why an action rather than a prop
 *
 * The panel is an overlay that opens on a click, for one of however many
 * people the organisation has. Loading every member's book of business with
 * the page to satisfy the one that might be opened is a query per colleague
 * on every single render of the companies screen.
 *
 * ## Why an action rather than a route handler
 *
 * A read through a Server Action is a POST with a CSRF origin check and no
 * URL, which is the shape I want here: the thing being read is a named
 * person's pipeline, and it has no business sitting in a GET anybody can
 * link, log or warm a cache with.
 *
 * The id is a reference and nothing more. The organisation comes from the
 * session, so an id belonging to another tenant finds no membership row and
 * returns null — the same answer as an id that does not exist, which is the
 * answer that leaks the least.
 */

export type ProfileResult =
  | { ok: true; profile: PersonProfile }
  | { ok: false; error: string };

export async function loadProfileAction(userId: number): Promise<ProfileResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: "That is not a person." };
  }

  const profile = await personProfile(context.org.id, id);
  if (!profile) return { ok: false, error: "Nobody in this workspace matches." };

  return { ok: true, profile };
}
