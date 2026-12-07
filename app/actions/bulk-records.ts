"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { isCrmResource, type CrmResource } from "@/lib/crm-api";
import { bulkRecordOptions, bulkUpdateRecords } from "@/lib/db/bulk-records";
export async function bulkOptionsAction(resource: CrmResource, after = 0) {
  const g = await writeContext();
  if (!g.ok) return g;
  if (!isCrmResource(resource) || !Number.isSafeInteger(after) || after < 0)
    return { ok: false as const, error: "Invalid resource/cursor." };
  return {
    ok: true as const,
    rows: await bulkRecordOptions(g.context.org.id, resource, after),
  };
}
export async function bulkUpdateAction(
  resource: CrmResource,
  records: { id: number; revision: number }[],
  field: string,
  value: unknown,
) {
  const g = await writeContext();
  if (!g.ok) return g;
  const result = await bulkUpdateRecords(
    g.context.org.id,
    g.context.user.id,
    resource,
    records,
    field,
    value,
  );
  if (result.ok) refresh();
  return result;
}
