import "server-only";
import { withOrg } from "./client";
import { id, text } from "@/lib/validation";
/** Validate every selected revision before updating anything. A stale bulk
 * operation must not silently overwrite changes made by another colleague. */
export async function bulkCompanySegment(
  org: number,
  actor: number,
  records: { id: number; revision: number }[],
  segment: string,
) {
  if (
    !Array.isArray(records) ||
    !records.length ||
    records.length > 500 ||
    !records.every((r) => r && id(r.id) && id(r.revision)) ||
    new Set(records.map((r) => r.id)).size !== records.length ||
    !text(segment, 100)
  )
    return {
      ok: false as const,
      error:
        "Choose up to 500 current accounts and a segment under 100 characters.",
    };
  return withOrg(
    org,
    async (tx) => {
      const rows = (
        await tx.query<{ id: string; revision: number }>(
          "SELECT id,revision FROM companies WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL ORDER BY id FOR UPDATE",
          [records.map((r) => r.id)],
        )
      ).rows;
      if (
        rows.length !== records.length ||
        rows.some(
          (r) =>
            records.find((v) => v.id === Number(r.id))?.revision !== r.revision,
        )
      )
        return {
          ok: false as const,
          error:
            "An account changed. Reload the list before applying this update.",
        };
      await tx.query(
        "UPDATE companies SET segment=$2,updated_at=now() WHERE id=ANY($1::bigint[])",
        [records.map((r) => r.id), segment.trim() || null],
      );
      return { ok: true as const };
    },
    actor,
  );
}
