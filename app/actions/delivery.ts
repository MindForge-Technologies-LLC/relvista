"use server";
import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
export async function saveDeliveryPreferences(email: boolean, digest: boolean) {
  const c = await requireContext();
  if (!c) return { ok: false, error: "Sign in first." };
  if (typeof email !== "boolean" || typeof digest !== "boolean")
    return { ok: false, error: "Invalid preferences." };
  await withOrg(
    c.org.id,
    async (tx) => {
      await tx.query(
        "INSERT INTO delivery_preferences(org_id,user_id,email_enabled,weekly_digest) VALUES($1,$2,$3,$4) ON CONFLICT(org_id,user_id) DO UPDATE SET email_enabled=excluded.email_enabled,weekly_digest=excluded.weekly_digest",
        [c.org.id, c.user.id, email, digest],
      );
    },
    c.user.id,
  );
  refresh();
  return { ok: true };
}
