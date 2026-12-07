"use server";

import { billingWriteError } from "@/lib/db/billing";

import { parseMoney } from "@/lib/money";
import { day, id as validId } from "@/lib/validation";
import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import {
  createDeal,
  dealDetail,
  moveDeal,
  updateDeal,
  type DealDetail,
  type MoveResult,
} from "@/lib/db/deals";
import { listMembers } from "@/lib/db/org";

/**
 * Moving a deal between stages.
 *
 * ## This is a public endpoint
 *
 * A Server Action compiles to an action id and a POST route. Anybody who can
 * send that POST reaches this function — rendering the board behind a signed-
 * in page gates the *UI*, not the action. So the session is resolved here,
 * every time, and the organisation comes from it.
 *
 * The caller supplies two integers: which deal, and which stage. Nothing
 * else. The deal's current stage, its probability, its company and its
 * pipeline are all re-read server-side inside the tenant scope, so a forged
 * request cannot assert ownership of a row or move one between tenants —
 * under row-level security a deal belonging to another organisation simply
 * does not exist for this session.
 *
 * ## Why it returns a result instead of throwing
 *
 * A refused move is an ordinary outcome: the deal was deleted in another tab,
 * or the stage belongs to a different pipeline. The board shows that and puts
 * the card back. A thrown error would surface as an unhandled rejection in
 * the client and tell the user nothing.
 *
 * `refresh()` rather than `revalidatePath`: this page reads Postgres directly
 * on every request and has nothing in the data cache to invalidate. It
 * re-renders the route server-side and ships the new payload in the same
 * roundtrip, so the move is visible without a second request.
 */
export async function moveDealAction(
  dealId: number,
  stageId: number,
): Promise<MoveResult> {
  const context = await requireContext();
  if (!context) return { ok: false, reason: "not-found" };
  if (await billingWriteError(context.org.id))
    return { ok: false, reason: "read-only" };

  /*
   * Viewers do not move deals. The check is here rather than only on the
   * button, because the button is not a security boundary.
   */
  if (context.org.role === "viewer") return { ok: false, reason: "not-found" };

  const result = await moveDeal(
    context.org.id,
    context.user.id,
    dealId,
    stageId,
  );

  // `unchanged` means the deal is already there — nothing moved, so there is
  // nothing to re-render, and refreshing would discard an optimistic update
  // for no reason.
  if (result.ok) refresh();

  return result;
}

/*------------------------------------------------------------------------
 * Creating, reading and editing one deal
 *
 * Same boundary as the move above: the session decides the tenant, every id
 * is re-read inside the scope, and the viewer role is refused here rather
 * than only in the UI.
 *----------------------------------------------------------------------*/

export type DealResult =
  | { ok: true; dealId: number }
  | { ok: false; error: string };

const MAX_VALUE_MINOR = 100_000_000_000; // $1bn, in cents.

/** A date column takes a date; anything else is a 22007 the user cannot read. */
function closeDate(value: string | null | undefined) {
  if (!value) return { ok: true as const, value: null };
  if (!day(value))
    return { ok: false as const, error: "That close date is not a date." };
  return { ok: true as const, value };
}

function wholeNumber(value: unknown, max: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : null;
}

/** Shared by create and update: everything except which company and stage. */
async function readFields(
  input: {
    name?: string;
    value?: string;
    probability?: number;
    expectedClose?: string | null;
    ownerId?: number | null;
  },
  orgId: number,
) {
  const name = String(input.name ?? "").trim();
  if (name.length < 1 || name.length > 200) {
    return {
      ok: false as const,
      error: "A deal needs a name, up to 200 characters.",
    };
  }

  const value = parseMoney(input.value, MAX_VALUE_MINOR);
  if (value === null)
    return { ok: false as const, error: "That value looks wrong." };

  const probability = wholeNumber(input.probability, 100);
  if (probability === null) {
    return { ok: false as const, error: "Probability must be 0 to 100." };
  }

  const close = closeDate(input.expectedClose);
  if (!close.ok) return { ok: false as const, error: close.error };

  let ownerId: number | null = null;
  if (input.ownerId !== null && input.ownerId !== undefined) {
    // A foreign key to `users` is satisfied by anybody in the product. Only a
    // membership makes somebody a colleague.
    const members = await listMembers(orgId);
    const member = members.find(
      (candidate) => candidate.id === Number(input.ownerId),
    );
    if (!member)
      return {
        ok: false as const,
        error: "That owner is not in this workspace.",
      };
    ownerId = member.id;
  }

  return {
    ok: true as const,
    fields: {
      name,
      valueMinor: value,
      probability,
      expectedClose: close.value,
      ownerId,
    },
  };
}

const CREATE_REFUSED: Record<
  "no-company" | "no-stage" | "not-found" | "conflict",
  string
> = {
  conflict:
    "This deal changed while you were editing. Your draft is still here; copy it before reopening the deal to review the latest version.",
  "no-company": "That account is not in this workspace.",
  "no-stage": "That pipeline stage is not available.",
  "not-found": "That deal is no longer available.",
};

export async function createDealAction(input: {
  companyId: number;
  stageId: number;
  name: string;
  value: string;
  probability: number;
  expectedClose: string | null;
  ownerId: number | null;
}): Promise<DealResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot add deals." };
  }

  const companyId = Math.floor(Number(input.companyId));
  const stageId = Math.floor(Number(input.stageId));
  if (!Number.isInteger(companyId) || companyId <= 0) {
    return { ok: false, error: "Choose an account for this deal." };
  }
  if (!Number.isInteger(stageId) || stageId <= 0) {
    return { ok: false, error: "Choose a stage for this deal." };
  }

  const read = await readFields(input, context.org.id);
  if (!read.ok) return { ok: false, error: read.error };

  const result = await createDeal(context.org.id, context.user.id, {
    companyId,
    stageId,
    ...read.fields,
  });

  if (!result.ok) return { ok: false, error: CREATE_REFUSED[result.reason] };

  refresh();
  return { ok: true, dealId: result.dealId };
}

export async function updateDealAction(
  dealId: number,
  input: {
    revision: number;
    name: string;
    value: string;
    probability: number;
    expectedClose: string | null;
    ownerId: number | null;
  },
): Promise<DealResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot edit deals." };
  }

  const id = Math.floor(Number(dealId));
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: "That is not a deal." };
  }

  const read = await readFields(input, context.org.id);
  if (!read.ok) return { ok: false, error: read.error };

  if (!validId(input.revision))
    return { ok: false, error: "Reopen the deal before editing." };
  const result = await updateDeal(context.org.id, context.user.id, id, {
    ...read.fields,
    revision: input.revision,
  });
  if (!result.ok) return { ok: false, error: CREATE_REFUSED[result.reason] };

  refresh();
  return { ok: true, dealId: result.dealId };
}

export type DealDetailResult =
  | { ok: true; deal: DealDetail }
  | { ok: false; error: string };

export async function loadDealAction(
  dealId: number,
): Promise<DealDetailResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const id = Math.floor(Number(dealId));
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: "That is not a deal." };
  }

  const deal = await dealDetail(context.org.id, id);
  if (!deal) return { ok: false, error: "That deal is no longer available." };

  return { ok: true, deal };
}
