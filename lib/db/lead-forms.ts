import "server-only";
import { withOrg, unscoped } from "./client";
import { id, text } from "@/lib/validation";
import {
  validLeadForm,
  type LeadFormInput,
  type LeadForm,
} from "@/lib/lead-forms";
import { newToken, hashToken } from "./invitations";
import { billingWriteError, featureError } from "./billing";
const projection = `id::float8 AS id,public_id AS "publicId",title,description,source,owner_id::float8 AS "ownerId",show_company AS "showCompany",show_notes AS "showNotes",privacy_url AS "privacyUrl",success_message AS "successMessage",enabled,revision`;
export async function leadForms(org: number) {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<LeadForm>(
          `SELECT ${projection} FROM lead_forms WHERE deleted_at IS NULL ORDER BY id DESC`,
        )
      ).rows,
  );
}
export async function saveLeadForm(
  org: number,
  actor: number,
  input: LeadFormInput,
  existing?: { id: number; revision: number },
) {
  if (
    !validLeadForm(input) ||
    (existing && (!id(existing.id) || !id(existing.revision)))
  )
    return {
      ok: false as const,
      error: "Check the form fields and provide an HTTPS privacy policy link.",
    };
  return withOrg(
    org,
    async (tx) => {
      if (
        input.ownerId !== null &&
        !(
          await tx.query(
            "SELECT user_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 AND m.deleted_at IS NULL AND m.role<>'viewer' AND u.deleted_at IS NULL",
            [input.ownerId],
          )
        ).rowCount
      )
        return {
          ok: false as const,
          error: "Choose an active editor as the lead owner.",
        };
      const values = [
        input.title.trim(),
        input.description.trim(),
        input.source.trim(),
        input.ownerId,
        input.showCompany,
        input.showNotes,
        input.privacyUrl.trim(),
        input.successMessage.trim(),
      ];
      if (existing) {
        const result = await tx.query(
          "UPDATE lead_forms SET title=$1,description=$2,source=$3,owner_id=$4,show_company=$5,show_notes=$6,privacy_url=$7,success_message=$8 WHERE id=$9 AND revision=$10 AND deleted_at IS NULL RETURNING id",
          [...values, existing.id, existing.revision],
        );
        if (!result.rowCount)
          return {
            ok: false as const,
            error: "Form changed. Reload before saving.",
          };
      } else
        await tx.query(
          "INSERT INTO lead_forms(title,description,source,owner_id,show_company,show_notes,privacy_url,success_message,org_id,created_by,public_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [...values, org, actor, newToken()],
        );
      return { ok: true as const };
    },
    actor,
  );
}
export async function setLeadFormEnabled(
  org: number,
  actor: number,
  form: number,
  revision: number,
  enabled: boolean,
) {
  if (!id(form) || !id(revision) || typeof enabled !== "boolean")
    return { ok: false as const, error: "Invalid form." };
  return withOrg(
    org,
    async (tx) => {
      const result = await tx.query(
        "UPDATE lead_forms SET enabled=$3 WHERE id=$1 AND revision=$2 AND deleted_at IS NULL RETURNING id",
        [form, revision, enabled],
      );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error: "Form changed. Reload before publishing.",
          };
    },
    actor,
  );
}
export async function publicLeadForm(token: string) {
  const identity = await unscoped.leadFormIdentity(token);
  if (
    !identity ||
    (await billingWriteError(identity.orgId)) ||
    (await featureError(identity.orgId, "leadForms"))
  )
    return null;
  return withOrg(
    identity.orgId,
    async (tx) =>
      (
        await tx.query<
          Pick<
            LeadForm,
            | "title"
            | "description"
            | "showCompany"
            | "showNotes"
            | "privacyUrl"
            | "successMessage"
          >
        >(
          `SELECT title,description,show_company AS "showCompany",show_notes AS "showNotes",privacy_url AS "privacyUrl",success_message AS "successMessage" FROM lead_forms WHERE id=$1 AND enabled AND deleted_at IS NULL`,
          [identity.id],
        )
      ).rows[0] ?? null,
  );
}
export async function submitLeadForm(
  token: string,
  key: string,
  input: unknown,
) {
  if (
    !/^[a-zA-Z0-9-]{16,64}$/.test(key) ||
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  )
    return { status: 400, error: "Invalid submission." };
  const v = input as Record<string, unknown>;
  if (
    !text(v.name, 200, true) ||
    !text(v.email, 320, true) ||
    !/^\S+@[^\s@]+\.[^\s@]+$/.test(v.email) ||
    !text(v.companyName ?? "", 200) ||
    !text(v.notes ?? "", 10000)
  )
    return {
      status: 400,
      error: "Enter a name, valid email and message within the field limits.",
    };
  const identity = await unscoped.leadFormIdentity(token);
  if (
    !identity ||
    (await billingWriteError(identity.orgId)) ||
    (await featureError(identity.orgId, "leadForms"))
  )
    return { status: 404, error: "This form is unavailable." };
  return withOrg(identity.orgId, async (tx) => {
    const form = (
      await tx.query<LeadForm>(
        `SELECT ${projection} FROM lead_forms f WHERE id=$1 AND enabled AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=f.created_by AND m.deleted_at IS NULL AND m.role IN ('owner','admin') AND u.deleted_at IS NULL) FOR UPDATE`,
        [identity.id],
      )
    ).rows[0];
    if (!form) return { status: 404, error: "This form is unavailable." };
    const values = {
      name: (v.name as string).trim(),
      email: (v.email as string).trim(),
      company: form.showCompany ? String(v.companyName ?? "").trim() : "",
      notes: form.showNotes ? String(v.notes ?? "").trim() : "",
    };
    const hash = await hashToken(JSON.stringify(values));
    const previous = (
      await tx.query<{ body_hash: string }>(
        "SELECT body_hash FROM lead_form_receipts WHERE form_id=$1 AND request_key=$2",
        [form.id, key],
      )
    ).rows[0];
    if (previous)
      return previous.body_hash === hash
        ? { status: 200, ok: true }
        : {
            status: 409,
            error:
              "This submission was already used. Reload the form for a new enquiry.",
          };
    const usage = (
      await tx.query<{ requests: number }>(
        "INSERT INTO lead_form_usage(org_id,form_id,minute) VALUES($1,$2,date_trunc('minute',now())) ON CONFLICT(form_id,minute) DO UPDATE SET requests=lead_form_usage.requests+1 RETURNING requests",
        [identity.orgId, form.id],
      )
    ).rows[0];
    if (usage.requests > 20)
      return {
        status: 429,
        error: "This form is busy. Please try again in a minute.",
      };
    // A removed owner falls back to unassigned; public input never chooses routing.
    const owner =
      form.ownerId !== null &&
      (
        await tx.query(
          "SELECT user_id FROM memberships WHERE user_id=$1 AND deleted_at IS NULL AND role<>'viewer'",
          [form.ownerId],
        )
      ).rowCount
        ? form.ownerId
        : null;
    const lead = (
      await tx.query<{ id: string }>(
        "INSERT INTO leads(org_id,name,email,company_name,source,notes,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
        [
          identity.orgId,
          values.name,
          values.email,
          values.company,
          form.source,
          values.notes,
          owner,
        ],
      )
    ).rows[0];
    await tx.query(
      "INSERT INTO lead_form_receipts(org_id,form_id,request_key,body_hash,lead_id) VALUES($1,$2,$3,$4,$5)",
      [identity.orgId, form.id, key, hash, lead.id],
    );
    return { status: 201, ok: true };
  });
}
