"use server";
import { planRefusal } from "@/lib/auth/plan";

import { billingWriteError } from "@/lib/db/billing";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { setForecastTarget } from "@/lib/db/forecast";

/**
 * Setting a month's target.
 *
 * ## Owners and admins only
 *
 * Unlike a deal edit, this is not somebody recording what they did — it is
 * the number the team is measured against. The same two roles that can
 * create a pipeline can set it; everybody else reads it.
 *
 * ## The period is validated, not parsed loosely
 *
 * The column takes a date and the constraint requires the first of a month.
 * Sending anything else earns a 22007 or a check violation, neither of which
 * says anything a person can act on — so the shape is checked here and the
 * message is about the month.
 */
export type TargetResult = { ok: true } | { ok: false; error: string };

const MAX_TARGET = 1_000_000_000; // Whole units, before the conversion to cents.

export async function setForecastTargetAction(
  period: string,
  amount: number,
): Promise<TargetResult> {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("reports");
  if (refused) return refused;
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };
  if (context.org.role !== "owner" && context.org.role !== "admin") {
    return { ok: false, error: "Only an owner or admin can set a target." };
  }

  if (!/^\d{4}-\d{2}-01$/.test(period)) {
    return { ok: false, error: "A target is set for a whole month." };
  }
  if (Number.isNaN(Date.parse(`${period}T12:00:00Z`))) {
    return { ok: false, error: "That is not a month." };
  }

  const whole = Math.floor(Number(amount));
  if (!Number.isFinite(whole) || whole < 0 || whole > MAX_TARGET) {
    return { ok: false, error: "That target looks wrong." };
  }

  // Whole units at the edge, cents in the column — the same rule as every
  // other money field, so a target and a pipeline can be compared.
  await setForecastTarget(context.org.id, context.user.id, period, whole * 100);

  refresh();
  return { ok: true };
}
