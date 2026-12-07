"use server";
import { operationalError } from "@/lib/operational-error";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { billingWriteError } from "@/lib/db/billing";
import { companyChoices } from "@/lib/db/companies";
import {
  contactEmails,
  importContacts,
  updateContactsByEmail,
} from "@/lib/db/contacts";
import {
  contactImportPlan,
  readContactImport,
  type DuplicateMode,
} from "@/lib/import-contacts";

/**
 * Importing a CSV of people.
 *
 * The same shape as the companies import, and for the same reasons: the raw
 * text travels, and this re-reads it with the workspace's real accounts and
 * real addresses. The dialog's preview is a courtesy — making it the
 * boundary would let anybody who can POST an action id file contacts under
 * another tenant's account or past the row cap.
 */

export type ImportContactsResult =
  | {
      ok: true;
      imported: number;
      /** How many were attached to an account rather than left loose. */
      linked: number;
      skippedDuplicates: number;
      skippedProblems: number;
      /** Existing contacts updated (mode "update"). */
      updated: number;
      /** Rows whose company column named something not in this workspace. */
      unmatchedCompanies: number;
    }
  | { ok: false; error: string };

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export async function importContactsAction(
  text: string,
  /** `true`/`false` is the old skip/create switch, still accepted. */
  duplicates: boolean | DuplicateMode,
): Promise<ImportContactsResult> {
  const mode: DuplicateMode =
    duplicates === true ? "skip" : duplicates === false ? "create" : duplicates;
  if (!["skip", "create", "update"].includes(mode))
    return { ok: false, error: "Choose what to do with duplicates." };
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  if (context.org.role === "viewer") {
    return { ok: false, error: "Viewers cannot import contacts." };
  }
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };

  const csv = String(text ?? "");
  if (csv.length === 0) return { ok: false, error: "That file is empty." };
  if (csv.length > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      error: "That file is over 2MB. Split it and import in parts.",
    };
  }

  const [companies, emails] = await Promise.all([
    companyChoices(context.org.id),
    contactEmails(context.org.id),
  ]);

  const reading = readContactImport(csv, { companies, existingEmails: emails });
  if (reading.fatal) return { ok: false, error: reading.fatal };

  const plan = contactImportPlan(reading.rows, mode);
  const rows = plan.create;
  if (rows.length === 0 && plan.update.length === 0) {
    return { ok: false, error: "Nothing in that file can be imported." };
  }

  try {
    const updated = await updateContactsByEmail(
      context.org.id,
      context.user.id,
      plan.update.map((row) => ({
        name: row.name,
        email: row.email!,
        title: row.title,
        phone: row.phone,
        companyId: row.company.state === "matched" ? row.company.id : null,
        isPrimary: false,
      })),
    );
    const { imported, linked } =
      rows.length === 0
        ? { imported: 0, linked: 0 }
        : await importContacts(
            context.org.id,
            context.user.id,
            rows.map((row) => ({
              name: row.name,
              email: row.email,
              title: row.title,
              phone: row.phone,
              // Only a single unambiguous match becomes a link. Unknown and
              // ambiguous both arrive null, and the counts below say how many.
              companyId:
                row.company.state === "matched" ? row.company.id : null,
              isPrimary: row.isPrimary,
            })),
          );

    refresh();
    return {
      ok: true,
      imported,
      linked,
      updated,
      skippedDuplicates:
        mode === "create"
          ? 0
          : reading.rows.filter(
              (row) => row.duplicate && row.problems.length === 0,
            ).length - plan.update.length,
      skippedProblems: reading.rows.filter((row) => row.problems.length > 0)
        .length,
      unmatchedCompanies: rows.filter(
        (row) =>
          row.company.state === "unknown" || row.company.state === "ambiguous",
      ).length,
    };
  } catch (error) {
    operationalError("contact_import_failed", error);
    return {
      ok: false,
      error: "Could not import this file. Nothing was saved.",
    };
  }
}

/**
 * What the preview needs: the accounts a company column can name, and the
 * addresses already taken.
 */
export type ContactImportContextResult =
  | { ok: true; companies: { id: number; name: string }[]; emails: string[] }
  | { ok: false; error: string };

export async function contactImportContextAction(): Promise<ContactImportContextResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };

  const [companies, emails] = await Promise.all([
    companyChoices(context.org.id),
    contactEmails(context.org.id),
  ]);

  return { ok: true, companies, emails };
}
