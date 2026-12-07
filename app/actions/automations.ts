"use server";
import { planRefusal } from "@/lib/auth/plan";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import {
  changeAutomation,
  createAutomation,
  type AutomationInput,
} from "@/lib/db/automations";

export async function createAutomationAction(input: AutomationInput) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("automations");
  if (refused) return refused;
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (!input || typeof input !== "object")
    return { ok: false as const, error: "Invalid automation." };
  const result = await createAutomation(
    context.org.id,
    context.user.id,
    context.org.role,
    input,
  );
  if (result.ok) refresh();
  return result;
}

export async function changeAutomationAction(
  id: unknown,
  revision: unknown,
  change: unknown,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("automations");
  if (refused) return refused;
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (
    typeof id !== "number" ||
    !Number.isSafeInteger(id) ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    !(change === "enable" || change === "disable" || change === "archive")
  )
    return { ok: false as const, error: "Invalid change." };
  const result = await changeAutomation(
    context.org.id,
    context.user.id,
    context.org.role,
    id,
    revision,
    change,
  );
  if (result.ok) refresh();
  return result;
}
