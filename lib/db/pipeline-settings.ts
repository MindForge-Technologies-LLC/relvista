import "server-only";
import { withOrg } from "./client";
import { id, text } from "@/lib/validation";
export type StageSettings = {
  id: number;
  revision: number;
  name: string;
  probability: number;
  outcome: "open" | "won" | "lost";
  archived: boolean;
};
export type PipelineSettings = {
  id: number;
  revision: number;
  name: string;
  isDefault: boolean;
  archived: boolean;
  stages: StageSettings[];
};
export async function pipelineSettings(org: number) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<PipelineSettings>(`SELECT p.id::float8 AS id,p.revision,p.name,p.is_default AS "isDefault",p.deleted_at IS NOT NULL AS archived,
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'revision',s.revision,'name',s.name,'probability',s.probability,'outcome',s.outcome,'archived',s.deleted_at IS NOT NULL) ORDER BY s.position,s.id) FROM pipeline_stages s WHERE s.pipeline_id=p.id),'[]') AS stages FROM pipelines p ORDER BY p.position,p.id`)
      ).rows,
  );
}
export async function savePipelineSettings(
  org: number,
  actor: number,
  input: PipelineSettings,
) {
  if (
    !input ||
    !id(input.id) ||
    !id(input.revision) ||
    !text(input.name, 100, true) ||
    typeof input.isDefault !== "boolean" ||
    typeof input.archived !== "boolean" ||
    !Array.isArray(input.stages) ||
    input.stages.length > 100 ||
    !input.stages.every(
      (s) =>
        (s.id === 0 || id(s.id)) &&
        id(s.revision) &&
        text(s.name, 100, true) &&
        Number.isInteger(s.probability) &&
        s.probability >= 0 &&
        s.probability <= 100 &&
        ["open", "won", "lost"].includes(s.outcome) &&
        typeof s.archived === "boolean",
    )
  )
    return { ok: false as const, error: "Check the pipeline fields." };
  return withOrg(
    org,
    async (tx) => {
      // A single workspace lock protects default switching and complete ordering.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `pipelines:${org}`,
      ]);
      const current = (
        await tx.query<{ id: string; revision: number; is_default: boolean }>(
          "SELECT id,revision,is_default FROM pipelines WHERE id=$1 FOR UPDATE",
          [input.id],
        )
      ).rows[0];
      if (!current || current.revision !== input.revision)
        return {
          ok: false as const,
          error: "This pipeline changed. Reload before editing.",
        };
      const old = (
        await tx.query<{ id: string; revision: number; outcome: string }>(
          "SELECT id,revision,outcome FROM pipeline_stages WHERE pipeline_id=$1 FOR UPDATE",
          [input.id],
        )
      ).rows;
      const existing = input.stages.filter((s) => s.id !== 0);
      if (
        existing.length !== old.length ||
        new Set(existing.map((s) => s.id)).size !== old.length ||
        old.some(
          (s) =>
            !existing.some(
              (n) => n.id === Number(s.id) && n.revision === s.revision,
            ),
        )
      )
        return {
          ok: false as const,
          error: "Stages changed. Reload before editing.",
        };
      if (
        !input.archived &&
        !input.stages.some((s) => !s.archived && s.outcome === "open")
      )
        return { ok: false as const, error: "Keep at least one open stage." };
      if (current.is_default && (input.archived || !input.isDefault))
        return {
          ok: false as const,
          error: "Make another pipeline the default first.",
        };
      if (
        input.archived &&
        (
          await tx.query(
            "SELECT id FROM deals WHERE pipeline_id=$1 AND deleted_at IS NULL LIMIT 1",
            [input.id],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "Archive or move the pipeline’s deals first.",
        };
      for (const s of existing) {
        const previous = old.find((o) => Number(o.id) === s.id)!;
        if (
          (s.archived || previous.outcome !== s.outcome) &&
          (
            await tx.query("SELECT id FROM deals WHERE stage_id=$1 LIMIT 1", [
              s.id,
            ])
          ).rowCount
        )
          return {
            ok: false as const,
            error:
              "A stage with deal history cannot be archived or change outcome. Move its active deals to a new stage; retain this stage for history.",
          };
      }
      if (input.isDefault && !input.archived)
        await tx.query(
          "UPDATE pipelines SET is_default=false WHERE is_default AND id<>$1",
          [input.id],
        );
      await tx.query(
        "UPDATE pipelines SET name=$2,is_default=$3,deleted_at=CASE WHEN $4 THEN coalesce(deleted_at,now()) ELSE NULL END,updated_at=now() WHERE id=$1",
        [input.id, input.name.trim(), input.isDefault, input.archived],
      );
      for (const [position, s] of input.stages.entries()) {
        if (s.id === 0)
          await tx.query(
            "INSERT INTO pipeline_stages(org_id,pipeline_id,name,position,probability,outcome) VALUES($1,$2,$3,$4,$5,$6)",
            [org, input.id, s.name.trim(), position, s.probability, s.outcome],
          );
        else
          await tx.query(
            "UPDATE pipeline_stages SET name=$2,position=$3,probability=$4,outcome=$5,deleted_at=CASE WHEN $6 THEN coalesce(deleted_at,now()) ELSE NULL END,updated_at=now() WHERE id=$1",
            [
              s.id,
              s.name.trim(),
              position,
              s.probability,
              s.outcome,
              s.archived,
            ],
          );
      }
      return { ok: true as const };
    },
    actor,
  );
}
