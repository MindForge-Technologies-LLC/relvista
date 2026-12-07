import "server-only";
import { requireContext } from "./context";
import { billingWriteError } from "@/lib/db/billing";

export async function writeContext(admin = false) {
  const context = await requireContext();
  if (!context) return { ok: false as const, error: "You are not signed in." };
  if (
    context.org.role === "viewer" ||
    (admin && !["owner", "admin"].includes(context.org.role))
  )
    return {
      ok: false as const,
      error: admin
        ? "Only owners and admins can change these settings."
        : "Viewers cannot make changes.",
    };
  const error = await billingWriteError(context.org.id);
  return error ? { ok: false as const, error } : { ok: true as const, context };
}
