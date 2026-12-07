import "server-only";
import { withOrg } from "./client";
import { BULK_FIELDS, isCrmResource, type CrmResource } from "@/lib/crm-api";
import { id } from "@/lib/validation";
import { RecordError, writeCrmRecord } from "./crm-records";
export async function bulkRecordOptions(
  org: number,
  resource: CrmResource,
  after = 0,
) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{ id: number; revision: number; name: string }>(
          `SELECT id::float8 AS id,revision,${resource === "tasks" ? "title" : "name"} AS name FROM ${resource} WHERE deleted_at IS NULL AND id>$1 ORDER BY id LIMIT 100`,
          [after],
        )
      ).rows,
  );
}
export async function bulkUpdateRecords(
  org: number,
  actor: number,
  resource: CrmResource,
  records: { id: number; revision: number }[],
  field: string,
  value: unknown,
) {
  if (
    !isCrmResource(resource) ||
    !BULK_FIELDS[resource].includes(field) ||
    !Array.isArray(records) ||
    !records.length ||
    records.length > 100 ||
    !records.every((r) => r && id(r.id) && id(r.revision)) ||
    new Set(records.map((r) => r.id)).size !== records.length
  )
    return {
      ok: false as const,
      error: "Choose up to 100 current records and a supported field.",
    };
  try {
    return await withOrg(
      org,
      async (tx) => {
        // Stable locking and one transaction make a stale/invalid row fail the whole
        // batch. No successful first half is committed when a later row is refused.
        await tx.query(
          `SELECT id FROM ${resource} WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE`,
          [records.map((r) => r.id)],
        );
        for (const record of [...records].sort((a, b) => a.id - b.id))
          await writeCrmRecord(
            tx,
            org,
            actor,
            resource,
            { [field]: value },
            record,
          );
        return { ok: true as const, count: records.length };
      },
      actor,
    );
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof RecordError
          ? error.message
          : "Could not apply this batch. Nothing was changed.",
    };
  }
}
