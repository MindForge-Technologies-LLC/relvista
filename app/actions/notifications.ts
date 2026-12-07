"use server";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { markNotificationsRead } from "@/lib/db/notifications";

/**
 * Marking notifications read.
 *
 * Read state is per person, so the user comes from the session and never from
 * the caller — otherwise one POST could clear somebody else's bell.
 *
 * `refresh()` is deliberately not called: the popover has already moved the
 * badge optimistically, and re-rendering the route underneath it while it is
 * open would be a visible lurch for something nobody is waiting on. The next
 * navigation reads the true state.
 */
export type MarkReadResult = { ok: boolean };

export async function markNotificationsReadAction(
  ids?: number[],
): Promise<MarkReadResult> {
  const context = await requireContext();
  if (!context) return { ok: false };

  const clean = ids
    ?.map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0);

  await markNotificationsRead(context.org.id, context.user.id, clean);
  return { ok: true };
}

/** Used after acting on one, where the page behind should catch up. */
export async function markNotificationsReadAndRefreshAction(ids?: number[]) {
  const result = await markNotificationsReadAction(ids);
  if (result.ok) refresh();
  return result;
}
