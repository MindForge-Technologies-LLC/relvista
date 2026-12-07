import "server-only";
import { withOrg } from "./client";
import { hashToken, newToken } from "./invitations";
import { API_PROFILES, type ApiProfile } from "@/lib/crm-api";
import { text } from "@/lib/validation";
export async function createApiKey(
  org: number,
  actor: number,
  name: string,
  profile: ApiProfile = "intake",
) {
  if (!text(name, 100, true) || !Object.hasOwn(API_PROFILES, profile))
    return { ok: false as const, error: "Give the key a name." };
  const token = `crm_${newToken()}`;
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "INSERT INTO api_keys(org_id,created_by,name,token_hash,scopes) VALUES($1,$2,$3,$4,$5)",
        [
          org,
          actor,
          name.trim(),
          await hashToken(token),
          API_PROFILES[profile],
        ],
      );
    },
    actor,
  );
  return { ok: true as const, token };
}
export async function intakeLead(
  identity: { orgId: number; userId: number; keyId: number },
  requestKey: string,
  input: unknown,
) {
  if (!/^[\w.-]{1,100}$/.test(requestKey))
    return {
      status: 400,
      error:
        "Provide an Idempotency-Key header (1–100 letters, numbers, dots, dashes or underscores).",
    };
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { status: 400, error: "Expected a lead object." };
  const v = input as Record<string, unknown>;
  if (
    !text(v.name, 200, true) ||
    !text(v.email ?? "", 320) ||
    !text(v.companyName ?? "", 200) ||
    !text(v.source ?? "API", 200, true) ||
    !text(v.notes ?? "", 10000) ||
    (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email)))
  )
    return { status: 400, error: "Invalid lead fields." };
  const values = {
    name: v.name.trim(),
    email: String(v.email ?? "").trim(),
    companyName: String(v.companyName ?? "").trim(),
    source: String(v.source ?? "API").trim(),
    notes: String(v.notes ?? ""),
  };
  const bodyHash = await hashToken(JSON.stringify(values));
  return withOrg(
    identity.orgId,
    async (tx) => {
      // Lock the key while validating revocation, quota, and receipt. Both retry
      // deduplication and lead creation commit in this same transaction.
      const key = await tx.query(
        "SELECT id FROM api_keys WHERE id=$1 AND 'leads:write'=ANY(scopes) AND revoked_at IS NULL AND expires_at>now() AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=api_keys.created_by AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND m.role IN ('owner','admin')) FOR UPDATE",
        [identity.keyId],
      );
      if (!key.rowCount) return { status: 401, error: "Invalid API key." };
      const usage = (
        await tx.query<{ requests: number }>(
          "INSERT INTO api_usage(org_id,key_id,minute) VALUES($1,$2,date_trunc('minute',now())) ON CONFLICT(key_id,minute) DO UPDATE SET requests=api_usage.requests+1 RETURNING requests",
          [identity.orgId, identity.keyId],
        )
      ).rows[0];
      if (usage.requests > 60)
        return {
          status: 429,
          error: "Rate limit exceeded. Retry in one minute.",
        };
      const previous = (
        await tx.query<{ body_hash: string; lead_id: string }>(
          "SELECT body_hash,lead_id FROM api_receipts WHERE key_id=$1 AND request_key=$2",
          [identity.keyId, requestKey],
        )
      ).rows[0];
      if (previous)
        return previous.body_hash === bodyHash
          ? { status: 200, id: Number(previous.lead_id) }
          : {
              status: 409,
              error: "This idempotency key was used for different data.",
            };
      const lead = (
        await tx.query<{ id: string }>(
          "INSERT INTO leads(org_id,name,email,company_name,source,notes,owner_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [
            identity.orgId,
            values.name,
            values.email || null,
            values.companyName,
            values.source,
            values.notes,
            identity.userId,
          ],
        )
      ).rows[0];
      await tx.query(
        "INSERT INTO api_receipts(org_id,key_id,request_key,body_hash,lead_id) VALUES($1,$2,$3,$4,$5)",
        [identity.orgId, identity.keyId, requestKey, bodyHash, lead.id],
      );
      return { status: 201, id: Number(lead.id) };
    },
    identity.userId,
  );
}
