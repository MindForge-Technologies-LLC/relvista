import "server-only";
import { withOrg } from "./client";
import { id } from "@/lib/validation";
export async function mergeRecords(
  org: number,
  actor: number,
  kind: "companies" | "contacts",
  source: number,
  target: number,
) {
  if (
    !["companies", "contacts"].includes(kind) ||
    !id(source) ||
    !id(target) ||
    source === target
  )
    return { ok: false as const, error: "Choose two different records." };
  return withOrg(
    org,
    async (tx) => {
      // Stable lock order avoids deadlocks when two admins choose opposite pairs.
      const rows = (
        await tx.query<{
          id: string;
          company_id?: string | null;
          name: string;
        }>(
          `SELECT * FROM ${kind} WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL AND merged_into_id IS NULL ORDER BY id FOR UPDATE`,
          [[source, target]],
        )
      ).rows;
      if (rows.length !== 2)
        return {
          ok: false as const,
          error: "A record changed, was archived or was already merged.",
        };
      const from = rows.find((r) => Number(r.id) === source)!,
        to = rows.find((r) => Number(r.id) === target)!;
      if (kind === "contacts" && from.company_id !== to.company_id)
        return {
          ok: false as const,
          error: "Contacts must belong to the same account before merging.",
        };
      if (kind === "companies") {
        // Keep the target primary contact. Any source primary becomes an ordinary
        // contact before reparenting to avoid violating the unique primary index.
        await tx.query(
          "UPDATE contacts SET is_primary=false WHERE company_id=$1 AND is_primary",
          [source],
        );
        await tx.query(
          "UPDATE contacts SET company_id=$2 WHERE company_id=$1",
          [source, target],
        );
        await tx.query("UPDATE deals SET company_id=$2 WHERE company_id=$1", [
          source,
          target,
        ]);
        await tx.query("UPDATE tasks SET company_id=$2 WHERE company_id=$1", [
          source,
          target,
        ]);
        // Flatten earlier merges so historical feeds can resolve one hop.
        await tx.query(
          "UPDATE companies SET merged_into_id=$2 WHERE merged_into_id=$1",
          [source, target],
        );
      } else {
        await tx.query(
          "UPDATE deal_stakeholders a SET deleted_at=now() WHERE contact_id=$1 AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM deal_stakeholders b WHERE b.deal_id=a.deal_id AND b.contact_id=$2 AND b.deleted_at IS NULL)",
          [source, target],
        );
        await tx.query(
          "UPDATE deal_stakeholders SET contact_id=$2 WHERE contact_id=$1 AND deleted_at IS NULL",
          [source, target],
        );
        await tx.query(
          "UPDATE contacts SET merged_into_id=$2 WHERE merged_into_id=$1",
          [source, target],
        );
      }
      await tx.query(
        `UPDATE ${kind} SET merged_into_id=$2,deleted_at=now() WHERE id=$1`,
        [source, target],
      );
      // Original activities are deliberately untouched; their source rows remain
      // in the export and the merged history is read through the alias.
      await tx.query(
        `INSERT INTO activities(org_id,user_id,company_id,contact_id,kind,subject) VALUES($1,$2,$3,$4,'note',$5)`,
        [
          org,
          actor,
          kind === "companies" ? target : to.company_id,
          kind === "contacts" ? target : null,
          `Merged ${from.name} into ${to.name}`.slice(0, 200),
        ],
      );
      return { ok: true as const };
    },
    actor,
  );
}
