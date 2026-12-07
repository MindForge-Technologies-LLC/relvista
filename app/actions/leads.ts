"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { saveLead, convertLead, type LeadInput } from "@/lib/db/leads";
import { parseMoney } from "@/lib/money";
export async function saveLeadAction(
  input: LeadInput,
  existing?: { id: number; revision: number },
) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  const result = await saveLead(
    gate.context.org.id,
    gate.context.user.id,
    input,
    existing,
  );
  if (result.ok) refresh();
  return result;
}
export async function convertLeadAction(
  id: number,
  revision: number,
  stage: number,
  value: string,
) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  const minor = parseMoney(value);
  if (minor === null)
    return {
      ok: false as const,
      error: "Enter a USD amount with up to two decimals.",
    };
  const result = await convertLead(
    gate.context.org.id,
    gate.context.user.id,
    id,
    revision,
    stage,
    minor,
  );
  if (result.ok) refresh();
  return result;
}
