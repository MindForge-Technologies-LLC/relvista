"use server";
import { planRefusal } from "@/lib/auth/plan";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { rotateEmailLogAddress } from "@/lib/db/email-log";
/** Revoke the member's BCC logging address and issue a new one. */
export async function rotateEmailLogAddressAction() {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("emailLogging");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  await rotateEmailLogAddress(g.context.org.id, g.context.user.id);
  refresh();
  return { ok: true as const };
}
