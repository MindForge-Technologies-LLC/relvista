import "server-only";
import { withOrg, type Tx } from "@/lib/db/client";
import { parseReportFilters, type ReportFilters } from "@/lib/report-filters";

export type SavedReport = {
  id: number;
  name: string;
  filters: ReportFilters;
  revision: number;
  updatedAt: string;
};
type DbReport = {
  id: string;
  name: string;
  filters: unknown;
  revision: number;
  updated_at: Date;
};
function toReport(row: DbReport): SavedReport {
  const filters = parseReportFilters(row.filters);
  // A future/invalid definition must fail closed, not become an all-deals report.
  if (!filters) throw new Error("Unsupported saved report filters");
  return {
    id: Number(row.id),
    name: row.name,
    filters,
    revision: row.revision,
    updatedAt: row.updated_at.toISOString(),
  };
}
export async function listSavedReports(orgId: number) {
  return withOrg(orgId, async (tx) => {
    const result = await tx.query<DbReport>(
      "SELECT * FROM saved_reports WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
    );
    return result.rows.map(toReport);
  });
}
export async function getSavedReport(orgId: number, id: number) {
  return withOrg(orgId, async (tx) => {
    const result = await tx.query<DbReport>(
      "SELECT * FROM saved_reports WHERE id = $1 AND deleted_at IS NULL",
      [id],
    );
    return result.rows[0] ? toReport(result.rows[0]) : null;
  });
}
export async function reportOptions(orgId: number) {
  return withOrg(orgId, async (tx) => {
    const pipelines = await tx.query<{ id: string; name: string }>(
      "SELECT id, name FROM pipelines WHERE deleted_at IS NULL ORDER BY name, id",
    );
    const members = await tx.query<{ id: string; name: string; email: string }>(
      `SELECT u.id, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.deleted_at IS NULL AND u.deleted_at IS NULL ORDER BY u.name, u.id`,
    );
    const choices: Record<string, { id: number; name: string }[]> = {};
    for (const table of ["pipeline_stages", "companies", "teams"] as const) {
      choices[table] = (
        await tx.query<{ id: number; name: string }>(
          `SELECT id::float8 AS id,name FROM ${table} WHERE deleted_at IS NULL ORDER BY name,id`,
        )
      ).rows;
    }
    return {
      stages: choices.pipeline_stages,
      companies: choices.companies,
      teams: choices.teams,
      pipelines: pipelines.rows.map((row) => ({ ...row, id: Number(row.id) })),
      members: members.rows.map((row) => ({ ...row, id: Number(row.id) })),
    };
  });
}
export type ReportOptions = Awaited<ReturnType<typeof reportOptions>>;

async function referencesExist(tx: Tx, filters: ReportFilters, lock = false) {
  for (const [key, table] of [
    ["stageId", "pipeline_stages"],
    ["companyId", "companies"],
    ["teamId", "teams"],
  ] as const) {
    if (
      filters[key] != null &&
      !(
        await tx.query(
          `SELECT id FROM ${table} WHERE id=$1 AND deleted_at IS NULL ${lock ? "FOR SHARE" : ""}`,
          [filters[key]],
        )
      ).rowCount
    )
      return false;
  }
  if (filters.pipelineId !== null) {
    const found = await tx.query(
      `SELECT id FROM pipelines WHERE id = $1 AND deleted_at IS NULL ${lock ? "FOR SHARE" : ""}`,
      [filters.pipelineId],
    );
    if (!found.rowCount) return false;
  }
  if (typeof filters.owner === "number") {
    const found = await tx.query(
      `SELECT m.id FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.user_id = $1 AND m.deleted_at IS NULL AND u.deleted_at IS NULL ${lock ? "FOR SHARE OF m, u" : ""}`,
      [filters.owner],
    );
    if (!found.rowCount) return false;
  }
  return true;
}

async function writableActor(tx: Tx, actorId: number) {
  const actor = await tx.query(
    `SELECT id FROM memberships WHERE user_id = $1 AND deleted_at IS NULL
    AND role IN ('owner', 'admin', 'member') FOR SHARE`,
    [actorId],
  );
  return !!actor.rowCount;
}
export async function saveReport(
  orgId: number,
  actorId: number,
  name: string,
  filters: ReportFilters,
  existing?: { id: number; revision: number },
) {
  if (
    !parseReportFilters(filters) ||
    !name.trim() ||
    name.trim().length > 100 ||
    name.includes("\0")
  )
    return { ok: false as const, error: "Invalid report definition." };
  return withOrg(
    orgId,
    async (tx) => {
      if (!(await writableActor(tx, actorId)))
        return {
          ok: false as const,
          error: "You cannot change reports in this workspace.",
        };
      if (!(await referencesExist(tx, filters, true)))
        return {
          ok: false as const,
          error:
            "A selected pipeline or owner is no longer available in this workspace.",
        };
      const result = existing
        ? await tx.query<{ id: string }>(
            `UPDATE saved_reports SET name = $3, filters = $4::jsonb,
          updated_by = $5, updated_at = now(), revision = revision + 1
          WHERE id = $1 AND revision = $2 AND deleted_at IS NULL RETURNING id`,
            [
              existing.id,
              existing.revision,
              name.trim(),
              JSON.stringify(filters),
              actorId,
            ],
          )
        : await tx.query<{ id: string }>(
            `INSERT INTO saved_reports (org_id, name, filters, created_by, updated_by)
          VALUES ($1, $2, $3::jsonb, $4, $4) RETURNING id`,
            [orgId, name.trim(), JSON.stringify(filters), actorId],
          );
      if (!result.rows[0])
        return {
          ok: false as const,
          error: "This report changed or was archived. Reload before editing.",
        };
      return { ok: true as const, id: Number(result.rows[0].id) };
    },
    actorId,
  );
}
export async function archiveReport(
  orgId: number,
  actorId: number,
  id: number,
  revision: number,
) {
  return withOrg(
    orgId,
    async (tx) => {
      if (!(await writableActor(tx, actorId)))
        return {
          ok: false as const,
          error: "You cannot change reports in this workspace.",
        };
      const result = await tx.query(
        `UPDATE saved_reports SET deleted_at = now(), updated_at = now(),
      updated_by = $3, revision = revision + 1 WHERE id = $1 AND revision = $2 AND deleted_at IS NULL`,
        [id, revision, actorId],
      );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error:
              "This report changed or was archived. Reload before archiving.",
          };
    },
    actorId,
  );
}

export type ReportDeal = {
  id: number;
  pipelineId: number;
  name: string;
  company: string;
  owner: string | null;
  stage: string;
  outcome: string;
  currency: string;
  valueMinor: string;
  expectedClose: string | null;
};
export type ReportTotal = {
  currency: string;
  count: number;
  open: number;
  won: number;
  lost: number;
  valueMinor: string;
};
export type SavedReportResult = {
  available: boolean;
  deals: ReportDeal[];
  totals: ReportTotal[];
  matched: number;
};
export const SAVED_REPORT_LIMIT = 200;

export async function runSavedReport(
  orgId: number,
  filters: ReportFilters,
  // The page shows the largest 200 and says when there are more; an export
  // asks for the lot, up to its own ceiling. The totals are uncapped either
  // way — they are computed from every match, not from the rows returned.
  limit: number = SAVED_REPORT_LIMIT,
): Promise<SavedReportResult> {
  if (!parseReportFilters(filters)) throw new Error("Invalid report filters");
  return withOrg(orgId, async (tx) => {
    if (!(await referencesExist(tx, filters)))
      return { available: false, deals: [], totals: [], matched: 0 };
    // One statement/snapshot for the rows and the uncapped totals. Currency
    // stays a grouping key: summing dollars and euros would invent a value.
    const result = await tx.query<{
      deals: ReportDeal[];
      totals: ReportTotal[];
    }>(
      `
      WITH matched AS MATERIALIZED (
        SELECT d.id, d.pipeline_id, d.name, c.name AS company, u.name AS owner,
               s.name AS stage, s.outcome, d.currency, d.value_minor,
               to_char(d.expected_close, 'YYYY-MM-DD') AS expected_close
          FROM deals d
          JOIN companies c ON c.id = d.company_id AND c.deleted_at IS NULL
          JOIN pipelines p ON p.id = d.pipeline_id AND p.deleted_at IS NULL
          JOIN pipeline_stages s ON s.id = d.stage_id AND s.pipeline_id = d.pipeline_id AND s.deleted_at IS NULL
          LEFT JOIN users u ON u.id = d.owner_id
         WHERE d.deleted_at IS NULL
           AND ($1::bigint IS NULL OR d.pipeline_id = $1)
           AND ($2::text = 'all' OR ($2 = 'unassigned' AND d.owner_id IS NULL) OR d.owner_id = $3::bigint)
           AND ($4::text = 'all' OR s.outcome = $4)
           AND ($5::text = 'any' OR ($5 = 'missing' AND d.expected_close IS NULL)
                OR ($5 = 'range' AND d.expected_close IS NOT NULL
                    AND ($6::date IS NULL OR d.expected_close >= $6)
                    AND ($7::date IS NULL OR d.expected_close <= $7)))
           AND ($8::text IS NULL OR d.currency = $8)
           AND ($10::bigint IS NULL OR d.stage_id=$10)
           AND ($11::bigint IS NULL OR d.company_id=$11)
           AND ($12::bigint IS NULL OR EXISTS(SELECT 1 FROM team_members tm WHERE tm.team_id=$12 AND tm.user_id=d.owner_id AND tm.deleted_at IS NULL))
           AND ($13::bigint IS NULL OR d.value_minor >= $13)
           AND ($14::bigint IS NULL OR d.value_minor <= $14)
      ), limited AS (SELECT * FROM matched ORDER BY value_minor DESC, id LIMIT $9),
      summary AS (
        SELECT currency, count(*)::int AS count,
          count(*) FILTER (WHERE outcome = 'open')::int AS open,
          count(*) FILTER (WHERE outcome = 'won')::int AS won,
          count(*) FILTER (WHERE outcome = 'lost')::int AS lost,
          sum(value_minor)::text AS "valueMinor"
        FROM matched GROUP BY currency
      )
      SELECT coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'pipelineId', pipeline_id, 'name', name, 'company', company,
        'owner', owner, 'stage', stage, 'outcome', outcome, 'currency', currency,
        'valueMinor', value_minor::text, 'expectedClose', expected_close)
        ORDER BY value_minor DESC, id) FROM limited), '[]') AS deals,
        coalesce((SELECT jsonb_agg(summary ORDER BY currency) FROM summary), '[]') AS totals`,
      [
        filters.pipelineId,
        typeof filters.owner === "number" ? "assigned" : filters.owner,
        typeof filters.owner === "number" ? filters.owner : null,
        filters.outcome,
        filters.close,
        filters.from,
        filters.to,
        filters.currency,
        limit,
        filters.stageId ?? null,
        filters.companyId ?? null,
        filters.teamId ?? null,
        filters.minValueMinor ?? null,
        filters.maxValueMinor ?? null,
      ],
    );
    const data = result.rows[0];
    return {
      ...data,
      available: true,
      matched: data.totals.reduce((sum, total) => sum + total.count, 0),
    };
  });
}
