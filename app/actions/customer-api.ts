"use server";
import { planRefusal } from "@/lib/auth/plan";
import type { ApiProfile } from "@/lib/crm-api";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { withOrg } from "@/lib/db/client";
import { createApiKey } from "@/lib/db/customer-api";
import { createWebhook } from "@/lib/db/webhooks";
import { id } from "@/lib/validation";
export async function createApiKeyAction(
  name: string,
  profile: ApiProfile = "intake",
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("api");
  if (refused) return refused;
  const g = await writeContext(true);
  if (!g.ok) return g;
  const r = await createApiKey(
    g.context.org.id,
    g.context.user.id,
    name,
    profile,
  );
  if (r.ok) refresh();
  return r;
}
export async function createWebhookAction(
  url: string,
  format: "json" | "slack",
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("api");
  if (refused) return refused;
  const g = await writeContext(true);
  if (!g.ok) return g;
  const r = await createWebhook(
    g.context.org.id,
    g.context.user.id,
    url,
    format,
  );
  if (r.ok) refresh();
  return r;
}
export async function revokeIntegrationAction(
  kind: "key" | "webhook",
  recordId: number,
) {
  const g = await writeContext(true);
  if (!g.ok) return g;
  if (!["key", "webhook"].includes(kind) || !id(recordId))
    return { ok: false, error: "Invalid integration." };
  await withOrg(
    g.context.org.id,
    async (tx) => {
      if (kind === "key")
        await tx.query("UPDATE api_keys SET revoked_at=now() WHERE id=$1", [
          recordId,
        ]);
      else {
        await tx.query(
          "UPDATE webhook_endpoints SET deleted_at=now(),secret='' WHERE id=$1",
          [recordId],
        );
        await tx.query(
          "UPDATE webhook_deliveries SET status='canceled' WHERE endpoint_id=$1 AND status='pending'",
          [recordId],
        );
      }
    },
    g.context.user.id,
  );
  refresh();
  return { ok: true };
}
