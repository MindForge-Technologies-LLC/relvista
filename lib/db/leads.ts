import "server-only";
import { withOrg } from "./client";
import { id, text } from "@/lib/validation";
export type LeadInput = {
  name: string;
  email: string;
  companyName: string;
  source: string;
  notes: string;
  ownerId: number | null;
  status: "new" | "qualified" | "disqualified";
};
export type Lead = Omit<LeadInput, "status"> & {
  id: number;
  revision: number;
  status: LeadInput["status"] | "converted";
  dealId: number | null;
};
export async function listLeads(
  org: number,
  query = "",
  status = "all",
  page = 1,
) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<Lead & { total: number }>(
          `SELECT id::float8 AS id,revision,name,coalesce(email,'') AS email,company_name AS "companyName",source,notes,owner_id::float8 AS "ownerId",status,converted_deal_id::float8 AS "dealId",count(*) OVER()::int AS total FROM leads WHERE deleted_at IS NULL AND ($1='' OR strpos(lower(name||' '||coalesce(email,'')||' '||company_name),lower($1))>0) AND ($2='all' OR status=$2) ORDER BY id DESC LIMIT 100 OFFSET $3`,
          [query.slice(0, 200), status, Math.max(0, page - 1) * 100],
        )
      ).rows,
  );
}
export async function saveLead(
  org: number,
  actor: number,
  input: LeadInput,
  existing?: { id: number; revision: number },
) {
  if (
    !input ||
    !text(input.name, 200, true) ||
    !text(input.companyName, 200) ||
    !text(input.source, 200, true) ||
    !text(input.notes, 10000) ||
    !text(input.email, 320) ||
    (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) ||
    (input.ownerId !== null && !id(input.ownerId)) ||
    !["new", "qualified", "disqualified"].includes(input.status) ||
    (existing && (!id(existing.id) || !id(existing.revision)))
  )
    return { ok: false as const, error: "Check the lead fields." };
  return withOrg(
    org,
    async (tx) => {
      if (
        input.ownerId !== null &&
        !(
          await tx.query(
            "SELECT id FROM memberships WHERE user_id=$1 AND deleted_at IS NULL FOR SHARE",
            [input.ownerId],
          )
        ).rowCount
      )
        return { ok: false as const, error: "Choose a current member." };
      const values = [
        input.name.trim(),
        input.email.trim() || null,
        input.companyName.trim(),
        input.source.trim(),
        input.notes,
        input.ownerId,
        input.status,
      ];
      const result = existing
        ? await tx.query(
            `UPDATE leads SET name=$1,email=$2,company_name=$3,source=$4,notes=$5,owner_id=$6,status=$7,updated_at=now() WHERE id=$8 AND revision=$9 AND deleted_at IS NULL AND status<>'converted' RETURNING id`,
            [...values, existing.id, existing.revision],
          )
        : await tx.query(
            `INSERT INTO leads(name,email,company_name,source,notes,owner_id,status,org_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
            [...values, org],
          );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error: "This lead changed. Reload before editing.",
          };
    },
    actor,
  );
}
export async function convertLead(
  org: number,
  actor: number,
  leadId: number,
  revision: number,
  stageId: number,
  valueMinor: number,
) {
  if (
    ![leadId, revision, stageId].every(id) ||
    !Number.isSafeInteger(valueMinor) ||
    valueMinor < 0 ||
    valueMinor > 100_000_000_000
  )
    return { ok: false as const, error: "Invalid conversion fields." };
  return withOrg(
    org,
    async (tx) => {
      // Serializing conversions prevents two different enquiries racing to create
      // the same account/contact. Existing duplicates require explicit merge.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `lead-conversion:${org}`,
      ]);
      const lead = (
        await tx.query<{
          name: string;
          email: string | null;
          company_name: string;
          owner_id: string | null;
        }>(
          "SELECT * FROM leads WHERE id=$1 AND revision=$2 AND status='qualified' AND deleted_at IS NULL FOR UPDATE",
          [leadId, revision],
        )
      ).rows[0];
      if (!lead)
        return {
          ok: false as const,
          error: "Qualify this lead first, or reload its latest version.",
        };
      const stage = (
        await tx.query<{ pipeline_id: string; probability: number }>(
          "SELECT s.pipeline_id,s.probability FROM pipeline_stages s JOIN pipelines p ON p.id=s.pipeline_id WHERE s.id=$1 AND s.deleted_at IS NULL AND p.deleted_at IS NULL AND s.outcome='open' FOR SHARE OF s,p",
          [stageId],
        )
      ).rows[0];
      if (!stage)
        return { ok: false as const, error: "Choose an open pipeline stage." };
      const contacts = lead.email
        ? (
            await tx.query<{ id: string; company_id: string | null }>(
              "SELECT id,company_id FROM contacts WHERE lower(email)=lower($1) AND deleted_at IS NULL ORDER BY id FOR UPDATE",
              [lead.email],
            )
          ).rows
        : [];
      if (contacts.length > 1)
        return {
          ok: false as const,
          error:
            "Multiple contacts have this email. Merge duplicates before conversion.",
        };
      let companyId = contacts[0]?.company_id;
      if (
        companyId &&
        !(
          await tx.query(
            "SELECT id FROM companies WHERE id=$1 AND deleted_at IS NULL",
            [companyId],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "Restore the matching contact’s account before conversion.",
        };
      if (!companyId) {
        const name = lead.company_name || lead.name;
        const matches = (
          await tx.query<{ id: string }>(
            "SELECT id FROM companies WHERE lower(name)=lower($1) AND deleted_at IS NULL ORDER BY id FOR UPDATE",
            [name],
          )
        ).rows;
        if (matches.length > 1)
          return {
            ok: false as const,
            error: "Multiple accounts match. Merge them before conversion.",
          };
        companyId =
          matches[0]?.id ??
          (
            await tx.query<{ id: string }>(
              "INSERT INTO companies(org_id,name,owner_id) VALUES($1,$2,$3) RETURNING id",
              [org, name, lead.owner_id],
            )
          ).rows[0].id;
      }
      if (!contacts.length)
        await tx.query(
          "INSERT INTO contacts(org_id,company_id,name,email) VALUES($1,$2,$3,$4)",
          [org, companyId, lead.name, lead.email],
        );
      else if (!contacts[0].company_id)
        await tx.query("UPDATE contacts SET company_id=$2 WHERE id=$1", [
          contacts[0].id,
          companyId,
        ]);
      const deal = (
        await tx.query<{ id: string }>(
          "INSERT INTO deals(org_id,company_id,pipeline_id,stage_id,name,value_minor,probability,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [
            org,
            companyId,
            stage.pipeline_id,
            stageId,
            lead.company_name || lead.name,
            valueMinor,
            stage.probability,
            lead.owner_id,
          ],
        )
      ).rows[0];
      await tx.query(
        "UPDATE leads SET status='converted',converted_deal_id=$2,updated_at=now() WHERE id=$1",
        [leadId, deal.id],
      );
      await tx.query(
        "INSERT INTO activities(org_id,company_id,deal_id,user_id,kind,subject) VALUES($1,$2,$3,$4,'note',$5)",
        [
          org,
          companyId,
          deal.id,
          actor,
          `Converted lead: ${lead.name}`.slice(0, 200),
        ],
      );
      return { ok: true as const };
    },
    actor,
  );
}
