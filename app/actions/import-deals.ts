"use server";
import { operationalError } from "@/lib/operational-error";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { billingWriteError } from "@/lib/db/billing";
import { importDeals, previewDealImport } from "@/lib/db/import-deals";
import { MAX_DEAL_IMPORT_BYTES } from "@/lib/import-deals";

async function authorize(text: string, pipelineId: number) {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (context.org.role === "viewer")
    return { ok: false as const, error: "Viewers cannot import deals." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false as const, error: billingError };
  if (typeof text !== "string" || !text.trim())
    return { ok: false as const, error: "That file is empty." };
  if (new TextEncoder().encode(text).length > MAX_DEAL_IMPORT_BYTES)
    return {
      ok: false as const,
      error: "That file is over 2MB. Split it and import in parts.",
    };
  if (!Number.isSafeInteger(pipelineId) || pipelineId <= 0)
    return { ok: false as const, error: "Choose a pipeline." };
  return { ok: true as const, context };
}

export async function previewDealsImportAction(
  text: string,
  pipelineId: number,
) {
  const auth = await authorize(text, pipelineId);
  if (!auth.ok) return auth;
  try {
    return {
      ok: true as const,
      reading: await previewDealImport(auth.context.org.id, text, pipelineId),
    };
  } catch (error) {
    operationalError("deal_import_preview_failed", error);
    return {
      ok: false as const,
      error: "Could not preview this file. Please try again.",
    };
  }
}

export async function importDealsAction(
  text: string,
  pipelineId: number,
  skipDuplicates: boolean,
) {
  const auth = await authorize(text, pipelineId);
  if (!auth.ok) return auth;
  if (typeof skipDuplicates !== "boolean")
    return { ok: false as const, error: "Choose whether to skip duplicates." };
  let result;
  try {
    // Reparse raw CSV against live tenant rows; no IDs or preview results
    // supplied by the browser are trusted at the write boundary.
    result = await importDeals(
      auth.context.org.id,
      auth.context.user.id,
      text,
      pipelineId,
      skipDuplicates,
    );
  } catch (error) {
    operationalError("deal_import_failed", error);
    return {
      ok: false as const,
      error: "Could not import this file. Nothing was saved.",
    };
  }
  if (result.ok) refresh();
  return result;
}
