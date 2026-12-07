"use server";
import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { writeContext } from "@/lib/auth/write-context";
import {
  archiveContact,
  browseContacts,
  saveContact,
  type ContactInput,
} from "@/lib/db/contact-management";
import { contactFilters } from "@/lib/contact-filters";
import { id, text } from "@/lib/validation";
export async function saveContactAction(
  input: ContactInput,
  existing?: { id: number; revision: number },
) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  if (
    !input ||
    !text(input.name, 200, true) ||
    !text(input.email, 254) ||
    !text(input.phone, 60) ||
    !text(input.title, 120) ||
    (input.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) ||
    (input.companyId !== null && !id(input.companyId)) ||
    typeof input.isPrimary !== "boolean" ||
    (input.isPrimary && input.companyId === null) ||
    (existing !== undefined &&
      (!existing || !id(existing.id) || !id(existing.revision)))
  )
    return {
      ok: false as const,
      error: "Check the contact name, email, account and field lengths.",
    };
  try {
    const result = await saveContact(
      gate.context.org.id,
      gate.context.user.id,
      input,
      existing,
    );
    if (result.ok) refresh();
    return result;
  } catch {
    return {
      ok: false as const,
      error: "Could not save this contact. Reload and try again.",
    };
  }
}
export async function archiveContactAction(
  contactId: number,
  revision: number,
  archived: boolean,
) {
  const gate = await writeContext();
  if (!gate.ok) return gate;
  if (!id(contactId) || !id(revision) || typeof archived !== "boolean")
    return { ok: false as const, error: "Invalid contact." };
  try {
    const result = await archiveContact(
      gate.context.org.id,
      gate.context.user.id,
      contactId,
      revision,
      archived,
    );
    if (result.ok) refresh();
    return result;
  } catch {
    return { ok: false as const, error: "Could not change this contact." };
  }
}
export async function exportContactsAction(params: Record<string, string>) {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  const result = await browseContacts(
    context.org.id,
    contactFilters(params ?? {}),
    true,
  );
  if (result.total > 10000)
    return {
      ok: false as const,
      error: "More than 10,000 matches. Narrow the filters before exporting.",
    };
  return { ok: true as const, rows: result.rows };
}
