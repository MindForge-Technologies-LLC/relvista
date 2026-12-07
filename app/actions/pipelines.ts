"use server";

import { billingWriteError } from "@/lib/db/billing";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { createPipeline } from "@/lib/db/pipelines";

/**
 * Creating a pipeline.
 *
 * Like every Server Action this is a POST route anybody can reach, so the
 * session is resolved here and the organisation comes from it. The name is
 * the only thing the caller decides.
 *
 * Viewers are refused, and so are members: adding a board that everyone in
 * the organisation then sees in their sidebar is a shared change, not a
 * personal one.
 */
export type CreatePipelineResult =
  | { ok: true; id: number }
  | { ok: false; error: string };

export async function createPipelineAction(name: string): Promise<CreatePipelineResult> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const billingError = await billingWriteError(context.org.id);
  if (billingError) return { ok: false, error: billingError };

  if (context.org.role !== "owner" && context.org.role !== "admin") {
    return { ok: false, error: "Only owners and admins can add a pipeline." };
  }

  const trimmed = String(name ?? "").trim();
  if (trimmed.length < 1 || trimmed.length > 80) {
    return { ok: false, error: "Give the pipeline a name, up to 80 characters." };
  }

  try {
    const { id } = await createPipeline(context.org.id, context.user.id, trimmed);
    refresh();
    return { ok: true, id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return {
      ok: false,
      error: message.includes("needs a name")
        ? "Give the pipeline a name."
        : "Could not create that pipeline. Please try again.",
    };
  }
}
