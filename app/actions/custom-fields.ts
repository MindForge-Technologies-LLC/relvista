"use server";
import { planRefusal } from "@/lib/auth/plan";
import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { writeContext } from "@/lib/auth/write-context";
import {
  createCustomField,
  readCustomFields,
  saveCustomFields,
} from "@/lib/db/custom-fields";
import type { FieldEntity, FieldKind } from "@/lib/custom-fields";
export async function createCustomFieldAction(
  entity: FieldEntity,
  name: string,
  kind: FieldKind,
  options: string[],
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("customFields");
  if (refused) return refused;
  const g = await writeContext(true);
  if (!g.ok) return g;
  const r = await createCustomField(
    g.context.org.id,
    g.context.user.id,
    entity,
    name,
    kind,
    options,
  );
  if (r.ok) refresh();
  return r;
}
export async function readCustomFieldsAction(
  entity: FieldEntity,
  record: number,
) {
  const c = await requireContext();
  return c ? readCustomFields(c.org.id, entity, record) : [];
}
export async function saveCustomFieldsAction(
  entity: FieldEntity,
  record: number,
  values: Parameters<typeof saveCustomFields>[4],
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("customFields");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  const r = await saveCustomFields(
    g.context.org.id,
    g.context.user.id,
    entity,
    record,
    values,
  );
  if (r.ok) refresh();
  return r;
}
