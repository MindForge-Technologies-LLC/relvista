import "server-only";
import { withOrg, type Tx } from "@/lib/db/client";
import { insertNotification } from "@/lib/db/notifications";
import {
  importableDeals,
  readDealImport,
  type DealImportContext,
} from "@/lib/import-deals";

async function readContext(tx: Tx, lock = false): Promise<DealImportContext> {
  // A commit holds these rows against edits/archives until the batch lands.
  // Foreign keys alone would accept archived or other-tenant references.
  const companies = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM companies WHERE deleted_at IS NULL ORDER BY id ${lock ? "FOR SHARE" : ""}`,
  );
  const pipelines = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM pipelines WHERE deleted_at IS NULL ORDER BY id ${lock ? "FOR SHARE" : ""}`,
  );
  const stages = await tx.query<{
    id: string;
    name: string;
    pipeline_id: string;
    probability: number;
    outcome: "open" | "won" | "lost";
  }>(
    `SELECT id, name, pipeline_id, probability, outcome FROM pipeline_stages WHERE deleted_at IS NULL ORDER BY id ${lock ? "FOR SHARE" : ""}`,
  );
  const members = await tx.query<{ id: string; name: string; email: string }>(
    `SELECT u.id, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.deleted_at IS NULL AND u.deleted_at IS NULL ORDER BY u.id ${lock ? "FOR SHARE OF m, u" : ""}`,
  );
  const existing = await tx.query<{
    name: string;
    company_id: string;
    pipeline_id: string;
  }>(
    `SELECT name, company_id, pipeline_id FROM deals WHERE deleted_at IS NULL`,
  );
  return {
    companies: companies.rows.map((row) => ({ ...row, id: Number(row.id) })),
    pipelines: pipelines.rows.map((row) => ({ ...row, id: Number(row.id) })),
    stages: stages.rows.map((row) => ({
      ...row,
      id: Number(row.id),
      pipelineId: Number(row.pipeline_id),
    })),
    members: members.rows.map((row) => ({ ...row, id: Number(row.id) })),
    existing: existing.rows.map((row) => ({
      name: row.name,
      companyId: Number(row.company_id),
      pipelineId: Number(row.pipeline_id),
    })),
  };
}

export async function previewDealImport(
  orgId: number,
  text: string,
  pipelineId: number,
) {
  return withOrg(orgId, async (tx) =>
    readDealImport(text, await readContext(tx), pipelineId),
  );
}

export async function importDeals(
  orgId: number,
  actorId: number,
  text: string,
  pipelineId: number,
  skipDuplicates: boolean,
) {
  return withOrg(
    orgId,
    async (tx) => {
      // Two imports in the same workspace must check duplicates sequentially.
      // No global uniqueness constraint: distinct opportunities may share a name.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `deal-import:${orgId}`,
      ]);
      const reading = readDealImport(
        text,
        await readContext(tx, true),
        pipelineId,
      );
      if (reading.fatal) return { ok: false as const, error: reading.fatal };
      const rows = importableDeals(reading, skipDuplicates);
      if (!rows.length)
        return {
          ok: false as const,
          error:
            "Nothing in that file can be imported. Preview it again to see current matches.",
        };

      // One insert for deals and one for their activities, regardless of file
      // size. Both, and the notification, roll back together on any failure.
      await tx.query(
        `
      WITH added AS (
        INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id, name,
                           value_minor, currency, probability, expected_close, closed_at)
        SELECT $1, r."companyId", r."pipelineId", r."stageId", r."ownerId", r.name,
               r."valueMinor", 'USD', r.probability, r."expectedClose"::date,
               CASE WHEN r."closedDate" IS NULL THEN NULL
                    ELSE (r."closedDate"::date + time '12:00') AT TIME ZONE 'UTC' END
          FROM jsonb_to_recordset($3::jsonb) AS r(
            "companyId" bigint, "pipelineId" bigint, "stageId" bigint, "ownerId" bigint,
            name text, "valueMinor" bigint, probability integer, "expectedClose" text, "closedDate" text)
        RETURNING id, company_id, name
      )
      INSERT INTO activities (org_id, company_id, deal_id, user_id, kind, subject, import_batch_id)
      SELECT $1, company_id, id, $2, 'note', left('Imported ' || name, 200), $4::uuid FROM added`,
        [orgId, actorId, JSON.stringify(rows), crypto.randomUUID()],
      );
      await insertNotification(tx, orgId, {
        kind: "update",
        actorId,
        companyId: null,
        message: `imported ${rows.length} deal${rows.length === 1 ? "" : "s"}`,
      });
      return {
        ok: true as const,
        imported: rows.length,
        skippedProblems: reading.rows.filter((row) => row.problems.length > 0)
          .length,
        skippedDuplicates: skipDuplicates
          ? reading.rows.filter((row) => !row.problems.length && row.duplicate)
              .length
          : 0,
      };
    },
    actorId,
  );
}
