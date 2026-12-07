import "server-only";
import { withOrg, type Tx } from "./client";
import { id, text } from "@/lib/validation";
import {
  validCustomValue,
  type CustomField,
  type FieldEntity,
  type FieldKind,
} from "@/lib/custom-fields";
export async function createCustomField(
  org: number,
  actor: number,
  entity: FieldEntity,
  name: string,
  kind: FieldKind,
  options: string[],
) {
  if (
    !["companies", "contacts", "deals"].includes(entity) ||
    !text(name, 100, true) ||
    !["text", "number", "date", "boolean", "choice"].includes(kind) ||
    !Array.isArray(options) ||
    options.length > 100 ||
    !options.every((o) => text(o, 100, true)) ||
    (kind === "choice" && !options.length)
  )
    return {
      ok: false as const,
      error: "Check the field name, type and choices.",
    };
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "INSERT INTO custom_fields(org_id,entity_type,name,kind,options) VALUES($1,$2,$3,$4,$5::jsonb)",
        [org, entity, name.trim(), kind, JSON.stringify([...new Set(options)])],
      );
    },
    actor,
  );
  return { ok: true as const };
}
export async function readCustomFields(
  org: number,
  entity: FieldEntity,
  record: number,
) {
  if (!["companies", "contacts", "deals"].includes(entity) || !id(record))
    return [];
  return withOrg(org, async (tx) => {
    if (
      !(
        await tx.query(
          `SELECT id FROM ${entity} WHERE id=$1 AND deleted_at IS NULL`,
          [record],
        )
      ).rowCount
    )
      return [];
    return (
      await tx.query<CustomField>(
        `SELECT f.id::float8 AS id,f.name,f.kind,f.options,v.value,coalesce(v.revision,0) AS revision FROM custom_fields f LEFT JOIN custom_field_values v ON v.field_id=f.id AND v.entity_id=$2 WHERE f.entity_type=$1 AND f.deleted_at IS NULL ORDER BY f.id`,
        [entity, record],
      )
    ).rows;
  });
}
export async function saveCustomFields(
  org: number,
  actor: number,
  entity: FieldEntity,
  record: number,
  values: { fieldId: number; revision: number; value: unknown }[],
) {
  if (
    !["companies", "contacts", "deals"].includes(entity) ||
    !id(record) ||
    !Array.isArray(values) ||
    values.length > 100 ||
    !values.every(
      (v) =>
        v && id(v.fieldId) && Number.isInteger(v.revision) && v.revision >= 0,
    ) ||
    new Set(values.map((v) => v.fieldId)).size !== values.length
  )
    return { ok: false as const, error: "Invalid field values." };
  return withOrg(
    org,
    async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `custom:${org}:${entity}:${record}`,
      ]);
      if (
        !(
          await tx.query(
            `SELECT id FROM ${entity} WHERE id=$1 AND deleted_at IS NULL FOR SHARE`,
            [record],
          )
        ).rowCount
      )
        return { ok: false as const, error: "Record unavailable." };
      const fields = (
        await tx.query<CustomField>(
          `SELECT f.id::float8 AS id,f.name,f.kind,f.options,v.value,coalesce(v.revision,0) AS revision FROM custom_fields f LEFT JOIN custom_field_values v ON v.field_id=f.id AND v.entity_id=$2 WHERE f.entity_type=$1 AND f.deleted_at IS NULL`,
          [entity, record],
        )
      ).rows;
      for (const value of values) {
        const field = fields.find((f) => f.id === value.fieldId);
        if (!field || field.revision !== value.revision)
          return {
            ok: false as const,
            error: "Custom fields changed. Reload before saving.",
          };
        if (!validCustomValue(field, value.value))
          return { ok: false as const, error: `Check ${field.name}.` };
      }
      for (const value of values)
        await tx.query(
          "INSERT INTO custom_field_values(org_id,field_id,entity_id,value) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(field_id,entity_id) DO UPDATE SET value=excluded.value",
          [org, value.fieldId, record, JSON.stringify(value.value)],
        );
      return { ok: true as const };
    },
    actor,
  );
}

/*
 * Custom fields through the CRM API.
 *
 * A field a team defines used to be invisible to their own integration: the
 * API read and wrote only the fixed columns. These two helpers run inside the
 * API's transaction rather than opening their own, so a record and its custom
 * values commit or roll back together, under the record's revision check and
 * the request's idempotency receipt. There is no separate per-value revision
 * on this path for that reason — the record's revision already guards it.
 *
 * Values are keyed by field id, not name, because names can be edited and an
 * integration keyed on a name would silently start writing nowhere.
 */
const API_ENTITIES: readonly string[] = ["companies", "contacts", "deals"];

export function supportsCustomFields(entity: string): entity is FieldEntity {
  return API_ENTITIES.includes(entity);
}

export async function customValuesFor(
  tx: Tx,
  entity: FieldEntity,
  records: number[],
): Promise<Map<number, Record<string, unknown>>> {
  const out = new Map<number, Record<string, unknown>>();
  if (!records.length) return out;
  const { rows } = await tx.query<{
    entity_id: string;
    field_id: string;
    value: unknown;
  }>(
    `SELECT v.entity_id, v.field_id, v.value
       FROM custom_field_values v JOIN custom_fields f ON f.id = v.field_id
      WHERE f.entity_type = $1 AND f.deleted_at IS NULL AND v.entity_id = ANY($2::bigint[])`,
    [entity, records],
  );
  for (const row of rows) {
    const key = Number(row.entity_id);
    out.set(key, { ...(out.get(key) ?? {}), [row.field_id]: row.value });
  }
  return out;
}

export async function writeCustomValues(
  tx: Tx,
  org: number,
  entity: FieldEntity,
  record: number,
  input: unknown,
): Promise<string | null> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return "custom_fields must be an object keyed by field id.";
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > 100) return "Too many custom fields.";
  const fields = (
    await tx.query<CustomField>(
      "SELECT id::float8 AS id, name, kind, options FROM custom_fields WHERE entity_type = $1 AND deleted_at IS NULL",
      [entity],
    )
  ).rows;
  for (const [key, value] of entries) {
    const field = /^\d{1,15}$/.test(key)
      ? fields.find((f) => f.id === Number(key))
      : undefined;
    if (!field) return `Unknown custom field ${key}.`;
    if (!validCustomValue(field, value)) return `Check ${field.name}.`;
  }
  for (const [key, value] of entries)
    await tx.query(
      "INSERT INTO custom_field_values(org_id,field_id,entity_id,value) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(field_id,entity_id) DO UPDATE SET value=excluded.value",
      [org, Number(key), record, JSON.stringify(value)],
    );
  return null;
}

export async function listCustomFieldDefinitions(tx: Tx) {
  return (
    await tx.query<{
      id: string;
      entity: FieldEntity;
      name: string;
      kind: FieldKind;
      options: string[];
    }>(
      "SELECT id, entity_type AS entity, name, kind, options FROM custom_fields WHERE deleted_at IS NULL ORDER BY id",
    )
  ).rows;
}
