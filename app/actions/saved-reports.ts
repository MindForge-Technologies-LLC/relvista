"use server";
import { planRefusal } from "@/lib/auth/plan";
import { operationalError } from "@/lib/operational-error";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { billingWriteError } from "@/lib/db/billing";
import {
  archiveReport,
  runSavedReport,
  saveReport,
} from "@/lib/db/saved-reports";
import { parseReportFilters, positiveId } from "@/lib/report-filters";

async function writer() {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (context.org.role === "viewer")
    return {
      ok: false as const,
      error: "Viewers cannot change saved reports.",
    };
  const error = await billingWriteError(context.org.id);
  return error ? { ok: false as const, error } : { ok: true as const, context };
}

export async function saveReportAction(
  name: unknown,
  rawFilters: unknown,
  existing?: { id: number; revision: number },
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("savedReports");
  if (refused) return refused;
  const gate = await writer();
  if (!gate.ok) return gate;
  const filters = parseReportFilters(rawFilters);
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 100 ||
    name.includes("\0") ||
    !filters
  ) {
    return {
      ok: false as const,
      error: "Use a name of 1–100 characters and valid report filters.",
    };
  }
  if (
    existing !== undefined &&
    (!existing || !positiveId(existing.id) || !positiveId(existing.revision))
  ) {
    return { ok: false as const, error: "Invalid report reference." };
  }
  let result;
  try {
    result = await saveReport(
      gate.context.org.id,
      gate.context.user.id,
      name,
      filters,
      existing,
    );
  } catch (error) {
    operationalError("saving_report_failed", error);
    return {
      ok: false as const,
      error: "Could not save the report. Please try again.",
    };
  }
  if (result.ok) refresh();
  return result;
}

export async function archiveReportAction(id: number, revision: number) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("savedReports");
  if (refused) return refused;
  const gate = await writer();
  if (!gate.ok) return gate;
  if (!positiveId(id) || !positiveId(revision))
    return { ok: false as const, error: "Invalid report reference." };
  let result;
  try {
    result = await archiveReport(
      gate.context.org.id,
      gate.context.user.id,
      id,
      revision,
    );
  } catch (error) {
    operationalError("archiving_report_failed", error);
    return {
      ok: false as const,
      error: "Could not archive the report. Please try again.",
    };
  }
  // The client navigates away from the now-archived detail page. Refreshing
  // it here would render its 404 before the action result can be handled.
  return result;
}

export async function previewReportAction(rawFilters: unknown) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("savedReports");
  if (refused) return refused;
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  const filters = parseReportFilters(rawFilters);
  if (!filters)
    return { ok: false as const, error: "Check the filters and date range." };
  try {
    return {
      ok: true as const,
      result: await runSavedReport(context.org.id, filters),
    };
  } catch (error) {
    operationalError("report_preview_failed", error);
    return {
      ok: false as const,
      error: "Could not load the preview. Please try again.",
    };
  }
}
