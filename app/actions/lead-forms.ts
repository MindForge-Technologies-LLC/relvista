"use server";
import { planRefusal } from "@/lib/auth/plan";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { saveLeadForm, setLeadFormEnabled } from "@/lib/db/lead-forms";
import type { LeadFormInput } from "@/lib/lead-forms";
import { turnstileConfigured } from "@/lib/turnstile";
export async function saveLeadFormAction(
  input: LeadFormInput,
  existing?: { id: number; revision: number },
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("leadForms");
  if (refused) return refused;
  const g = await writeContext(true);
  if (!g.ok) return g;
  const result = await saveLeadForm(
    g.context.org.id,
    g.context.user.id,
    input,
    existing,
  );
  if (result.ok) refresh();
  return result;
}
export async function publishLeadFormAction(
  id: number,
  revision: number,
  enabled: boolean,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("leadForms");
  if (refused) return refused;
  const g = await writeContext(true);
  if (!g.ok) return g;
  if (enabled && !turnstileConfigured())
    return {
      ok: false as const,
      error: "Configure bot verification on this deployment before publishing.",
    };
  const result = await setLeadFormEnabled(
    g.context.org.id,
    g.context.user.id,
    id,
    revision,
    enabled,
  );
  if (result.ok) refresh();
  return result;
}
