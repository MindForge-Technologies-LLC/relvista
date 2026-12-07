import "server-only";
import { withOrg, type Tx } from "./client";
import { hashToken } from "./invitations";
import { billingWriteError, featureError } from "./billing";
import { readCrmRecords, writeCrmRecord, RecordError } from "./crm-records";
import type { CrmResource } from "@/lib/crm-api";
import { id } from "@/lib/validation";
import {
  customValuesFor,
  supportsCustomFields,
  writeCustomValues,
} from "./custom-fields";

/** Attach `custom_fields` to records of a resource that has them. */
async function withCustomFields<T extends { id: unknown }>(
  tx: Tx,
  resource: CrmResource,
  rows: T[],
): Promise<T[]> {
  if (!supportsCustomFields(resource)) return rows;
  const values = await customValuesFor(
    tx,
    resource,
    rows.map((r) => Number(r.id)),
  );
  return rows.map((r) => ({
    ...r,
    custom_fields: values.get(Number(r.id)) ?? {},
  }));
}
export type ApiIdentity = { orgId: number; userId: number; keyId: number };
export async function authorizeCrmApi(
  tx: Tx,
  identity: ApiIdentity,
  scope: string,
) {
  const key = (
    await tx.query<{ scopes: string[] }>(
      "SELECT scopes FROM api_keys k WHERE id=$1 AND created_by=$2 AND revoked_at IS NULL AND expires_at>now() AND EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=k.created_by AND m.deleted_at IS NULL AND m.role IN ('owner','admin') AND u.deleted_at IS NULL) FOR UPDATE",
      [identity.keyId, identity.userId],
    )
  ).rows[0];
  if (!key) throw new RecordError(401, "Invalid API key.");
  // The API is a Premium feature; a key made on Premium stops working on a
  // lower plan and works again when the workspace moves back.
  const planError = await featureError(identity.orgId, "api");
  if (planError) throw new RecordError(403, planError);
  if (!key.scopes.includes(scope))
    throw new RecordError(403, "API key lacks this scope.");
  const usage = (
    await tx.query<{ requests: number }>(
      "INSERT INTO api_usage(org_id,key_id,minute) VALUES($1,$2,date_trunc('minute',now())) ON CONFLICT(key_id,minute) DO UPDATE SET requests=api_usage.requests+1 RETURNING requests",
      [identity.orgId, identity.keyId],
    )
  ).rows[0];
  if (usage.requests > 60)
    throw new RecordError(429, "Rate limit exceeded. Retry in one minute.");
}
export async function crmApiRequest(
  identity: ApiIdentity,
  resource: CrmResource,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  record: number | undefined,
  input: unknown,
  key = "",
  after = 0,
) {
  if (
    (record !== undefined && !id(record)) ||
    !Number.isSafeInteger(after) ||
    after < 0
  )
    return { status: 400, error: "Invalid record/cursor." };
  if (method !== "GET" && (await billingWriteError(identity.orgId)))
    return { status: 403, error: "Workspace is read-only." };
  return withOrg(
    identity.orgId,
    async (tx) => {
      try {
        await authorizeCrmApi(
          tx,
          identity,
          method === "GET" ? "crm:read" : "crm:write",
        );
        if (method === "GET") {
          const rows = await withCustomFields(
            tx,
            resource,
            await readCrmRecords(tx, resource, after, record),
          );
          if (record)
            return rows[0]
              ? { status: 200, data: rows[0] }
              : { status: 404, error: "Record unavailable." };
          return {
            status: 200,
            data: rows.slice(0, 100),
            nextCursor: rows.length > 100 ? rows[99].id : null,
          };
        }
        if (!/^[\w.-]{1,100}$/.test(key))
          throw new RecordError(400, "Provide an Idempotency-Key.");
        if (!input || typeof input !== "object" || Array.isArray(input))
          throw new RecordError(400, "Expected a record object.");
        const {
          revision,
          custom_fields: customFields,
          ...patch
        } = input as Record<string, unknown>;
        if (customFields !== undefined && !supportsCustomFields(resource))
          throw new RecordError(400, "This resource has no custom fields.");
        if (method !== "POST" && (!record || !id(revision)))
          throw new RecordError(400, "An expected revision is required.");
        if (method === "POST" && revision !== undefined)
          throw new RecordError(400, "Creation does not accept a revision.");
        const hash = await hashToken(
          JSON.stringify([
            resource,
            method,
            record ?? null,
            Object.fromEntries(
              Object.entries(input).sort(([a], [b]) => a.localeCompare(b)),
            ),
          ]),
        );
        const previous = (
          await tx.query<{
            body_hash: string;
            response: Record<string, unknown>;
          }>(
            "SELECT body_hash,response FROM api_mutation_receipts WHERE key_id=$1 AND request_key=$2",
            [identity.keyId, key],
          )
        ).rows[0];
        if (previous)
          return previous.body_hash === hash
            ? { ...previous.response, status: 200 }
            : {
                status: 409,
                error: "Idempotency key reused with different data.",
              };
        await tx.query("SAVEPOINT record_write");
        try {
          let data = await writeCrmRecord(
            tx,
            identity.orgId,
            identity.userId,
            resource,
            patch,
            record ? { id: record, revision: revision as number } : undefined,
            method === "DELETE",
          );
          if (customFields !== undefined && supportsCustomFields(resource)) {
            if (method === "DELETE")
              throw new RecordError(400, "Archiving does not take custom_fields.");
            const problem = await writeCustomValues(
              tx,
              identity.orgId,
              resource,
              Number(data.id),
              customFields,
            );
            if (problem) throw new RecordError(400, problem);
          }
          [data] = await withCustomFields(tx, resource, [data]);
          const response = { data };
          await tx.query(
            "INSERT INTO api_mutation_receipts(org_id,key_id,request_key,body_hash,response) VALUES($1,$2,$3,$4,$5::jsonb)",
            [
              identity.orgId,
              identity.keyId,
              key,
              hash,
              JSON.stringify(response),
            ],
          );
          return { ...response, status: method === "POST" ? 201 : 200 };
        } catch (error) {
          await tx.query("ROLLBACK TO SAVEPOINT record_write");
          if (error instanceof RecordError) throw error;
          throw new RecordError(
            400,
            "Record could not be saved. Check field values and related records.",
          );
        }
      } catch (error) {
        if (error instanceof RecordError)
          return { status: error.status, error: error.message };
        throw error;
      }
    },
    identity.userId,
  );
}
