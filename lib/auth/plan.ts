import "server-only";
import { requireContext } from "@/lib/auth/context";
import { featureError } from "@/lib/db/billing";
import type { Feature } from "@/lib/pricing";

/**
 * The plan check every Server Action behind a paid feature makes first.
 *
 * Returns the refusal to send back, or null to carry on. Signed-out callers
 * get null here and are refused by the action's own sign-in check, so this
 * never decides authentication — only whether the workspace's plan
 * includes the feature (lib/pricing.ts FEATURE_PLAN). Hiding the page is
 * not the gate; this is.
 */
export async function planRefusal(feature: Feature): Promise<{ ok: false; error: string } | null> {
  const context = await requireContext();
  if (!context) return null;
  const error = await featureError(context.org.id, feature);
  return error ? { ok: false, error } : null;
}
