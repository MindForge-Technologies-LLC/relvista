import "server-only";
import type { Tx } from "./client";
import { day, id, text } from "@/lib/validation";
import type { CrmResource } from "@/lib/crm-api";
const fields: Record<CrmResource, string[]> = {
  // Profile fields from migration 0056 (Twenty comparison).
  companies: [
    "name",
    "segment",
    "owner_id",
    "employees",
    "linkedin_url",
    "city",
    "country",
    "annual_revenue_minor",
    "ideal_customer",
  ],
  contacts: [
    "name",
    "email",
    "phone",
    "title",
    "company_id",
    "linkedin_url",
    "city",
  ],
  deals: [
    "name",
    "company_id",
    "stage_id",
    "owner_id",
    "value_minor",
    "expected_close",
  ],
  tasks: [
    "title",
    "description",
    "company_id",
    "deal_id",
    "contact_id",
    "assignee_id",
    "due_on",
    "priority",
    "status",
  ],
};
const defaults: Record<CrmResource, Record<string, unknown>> = {
  companies: {
    segment: null,
    owner_id: null,
    employees: null,
    linkedin_url: null,
    city: null,
    country: null,
    annual_revenue_minor: null,
    ideal_customer: false,
  },
  contacts: {
    email: null,
    phone: null,
    title: null,
    company_id: null,
    linkedin_url: null,
    city: null,
  },
  deals: { owner_id: null, value_minor: 0, expected_close: null },
  tasks: {
    description: "",
    company_id: null,
    deal_id: null,
    contact_id: null,
    assignee_id: null,
    due_on: null,
    priority: "normal",
    status: "todo",
  },
};
export class RecordError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function readCrmRecords(
  tx: Tx,
  resource: CrmResource,
  after = 0,
  record?: number,
) {
  // Explicit columns avoid accidentally exposing future internal fields.
  const columns = [
    "id",
    "revision",
    ...fields[resource],
    "created_at",
    "updated_at",
    "deleted_at",
  ];
  const result = await tx.query(
    `SELECT ${columns.join(",")} FROM ${resource} WHERE ${record ? "id=$1" : "id>$1 AND deleted_at IS NULL"} ORDER BY id LIMIT 101`,
    [record ?? after],
  );
  return result.rows;
}
/** Shared transaction-level writer for API and bulk UI. Database triggers keep
 * audit and stage history identical regardless of the entry point. */
export async function writeCrmRecord(
  tx: Tx,
  org: number,
  actor: number,
  resource: CrmResource,
  patch: unknown,
  existing?: { id: number; revision: number },
  archive = false,
) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch))
    throw new RecordError(400, "Expected a record object.");
  const input = patch as Record<string, unknown>;
  if (Object.keys(input).some((k) => !fields[resource].includes(k)))
    throw new RecordError(400, "Unsupported field.");
  let before: Record<string, unknown> | undefined;
  if (existing) {
    before = (
      await tx.query(
        `SELECT * FROM ${resource} WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`,
        [existing.id],
      )
    ).rows[0];
    if (!before) throw new RecordError(404, "Record unavailable.");
    if (before.revision !== existing.revision)
      throw new RecordError(409, "Record changed. Reload its revision.");
  }
  const v = { ...defaults[resource], ...before, ...input };
  if (
    resource === "tasks" &&
    before?.sprint_id &&
    (
      await tx.query(
        "SELECT id FROM sprints WHERE id=$1 AND status='completed'",
        [before.sprint_id],
      )
    ).rowCount
  )
    throw new RecordError(409, "Completed sprint tasks cannot be changed.");
  if (archive) {
    if (!existing) throw new RecordError(400, "Record required.");
    await tx.query(
      `UPDATE ${resource} SET deleted_at=now(),updated_at=now() WHERE id=$1`,
      [existing.id],
    );
    return (await readCrmRecords(tx, resource, 0, existing.id))[0];
  }
  const nameField = resource === "tasks" ? "title" : "name";
  if (!text(v[nameField], 200, true))
    throw new RecordError(
      400,
      "A name/title of at most 200 characters is required.",
    );
  for (const key of [
    "owner_id",
    "assignee_id",
    "company_id",
    "deal_id",
    "contact_id",
    "stage_id",
  ])
    if (key in v && v[key] !== null && !id(Number(v[key])))
      throw new RecordError(400, `Invalid ${key}.`);
  // JSON numbers are required for incoming references; DB bigint strings are
  // accepted only when inherited from an already-scoped row.
  for (const key of [
    "owner_id",
    "assignee_id",
    "company_id",
    "deal_id",
    "contact_id",
    "stage_id",
  ])
    if (key in input && input[key] !== null && !id(input[key]))
      throw new RecordError(400, `Use an integer ${key}.`);
  for (const key of ["segment", "email", "phone", "title", "description"]) {
    if (!(key in v)) continue;
    const max =
      key === "description"
        ? 5000
        : key === "email"
          ? 320
          : key === "segment"
            ? 100
            : 200;
    if (v[key] !== null && !text(v[key], max))
      throw new RecordError(400, `Invalid ${key}.`);
  }
  if (
    resource === "contacts" &&
    v.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v.email))
  )
    throw new RecordError(400, "Invalid email.");
  // Profile fields: shape-checked here so a bad value is a clear 400, and
  // range-checked again by the column constraints in migration 0056.
  for (const key of ["city", "country"])
    if (key in input && input[key] !== null && !text(input[key], 100))
      throw new RecordError(400, `Invalid ${key}.`);
  if (
    "linkedin_url" in input &&
    input.linkedin_url !== null &&
    !(
      typeof input.linkedin_url === "string" &&
      /^https:\/\/([a-z]+\.)?linkedin\.com\/\S{1,280}$/.test(input.linkedin_url)
    )
  )
    throw new RecordError(
      400,
      "linkedin_url must be an https linkedin.com link.",
    );
  if (
    "employees" in input &&
    input.employees !== null &&
    !(Number.isInteger(input.employees) && (input.employees as number) >= 0)
  )
    throw new RecordError(400, "employees must be a non-negative integer.");
  if (
    "annual_revenue_minor" in input &&
    input.annual_revenue_minor !== null &&
    !(
      Number.isSafeInteger(input.annual_revenue_minor) &&
      (input.annual_revenue_minor as number) >= 0
    )
  )
    throw new RecordError(
      400,
      "annual_revenue_minor must be a non-negative integer in cents.",
    );
  if ("ideal_customer" in input && typeof input.ideal_customer !== "boolean")
    throw new RecordError(400, "ideal_customer must be true or false.");
  for (const key of ["expected_close", "due_on"])
    if (key in input && input[key] !== null && !day(input[key]))
      throw new RecordError(400, `Invalid ${key}.`);
  for (const key of ["owner_id", "assignee_id"])
    if (v[key] != null) {
      if (
        !(
          await tx.query(
            "SELECT m.user_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 AND m.deleted_at IS NULL AND m.role<>'viewer' AND u.deleted_at IS NULL FOR SHARE OF m",
            [v[key]],
          )
        ).rowCount
      )
        throw new RecordError(400, "Choose an active editor.");
    }
  if (
    v.company_id != null &&
    !(
      await tx.query(
        "SELECT id FROM companies WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
        [v.company_id],
      )
    ).rowCount
  )
    throw new RecordError(400, "Account unavailable.");
  if (
    resource === "contacts" &&
    before?.is_primary &&
    String(v.company_id) !== String(before.company_id)
  )
    throw new RecordError(
      409,
      "Move primary contacts from the contact editor.",
    );
  if (resource === "deals") {
    if (v.company_id == null || v.stage_id == null)
      throw new RecordError(400, "company_id and stage_id are required.");
    if (!Number.isSafeInteger(v.value_minor) || Number(v.value_minor) < 0) {
      if (!("value_minor" in input) && before)
        v.value_minor = String(before.value_minor);
      else
        throw new RecordError(
          400,
          "value_minor must be a non-negative safe integer in cents.",
        );
    }
    const stage = (
      await tx.query(
        "SELECT s.* FROM pipeline_stages s JOIN pipelines p ON p.id=s.pipeline_id WHERE s.id=$1 AND s.deleted_at IS NULL AND p.deleted_at IS NULL FOR SHARE OF s,p",
        [v.stage_id],
      )
    ).rows[0];
    if (!stage) throw new RecordError(400, "Stage unavailable.");
    if (before && String(before.pipeline_id) !== String(stage.pipeline_id))
      throw new RecordError(409, "Use a stage in the current pipeline.");
    v.pipeline_id = stage.pipeline_id;
    if (!before || String(before.stage_id) !== String(v.stage_id)) {
      v.probability = stage.probability;
      v.closed_at =
        stage.outcome === "open" ? null : (before?.closed_at ?? new Date());
    }
    if (before && String(before.company_id) !== String(v.company_id))
      throw new RecordError(
        409,
        "Move linked opportunities through account merging to preserve relationships.",
      );
  }
  if (resource === "tasks") {
    if (
      !["todo", "in_progress", "blocked", "done"].includes(String(v.status)) ||
      !["low", "normal", "high", "urgent"].includes(String(v.priority))
    )
      throw new RecordError(400, "Invalid task status or priority.");
    if (v.contact_id != null) {
      const contact = (
        await tx.query(
          "SELECT company_id FROM contacts WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
          [v.contact_id],
        )
      ).rows[0];
      if (
        !contact ||
        (v.company_id != null &&
          contact.company_id != null &&
          String(contact.company_id) !== String(v.company_id))
      )
        throw new RecordError(
          400,
          "The contact must be live and belong to the task's account.",
        );
    }
    if (v.deal_id != null) {
      const deal = (
        await tx.query(
          "SELECT company_id FROM deals WHERE id=$1 AND deleted_at IS NULL FOR SHARE",
          [v.deal_id],
        )
      ).rows[0];
      if (!deal || String(deal.company_id) !== String(v.company_id))
        throw new RecordError(
          400,
          "The deal must belong to the selected account.",
        );
    }
    if (
      before?.team_id &&
      v.assignee_id != null &&
      !(
        await tx.query(
          "SELECT id FROM team_members WHERE team_id=$1 AND user_id=$2 AND deleted_at IS NULL",
          [before.team_id, v.assignee_id],
        )
      ).rowCount
    )
      throw new RecordError(400, "Assignee must belong to the task team.");
    v.completed_at =
      v.status === "done" ? (before?.completed_at ?? new Date()) : null;
    v.completed_by =
      v.status === "done" ? (before?.completed_by ?? actor) : null;
  }
  const columns = [
    ...fields[resource],
    ...(resource === "deals"
      ? ["pipeline_id", "probability", "closed_at"]
      : []),
    ...(resource === "tasks" ? ["completed_at", "completed_by"] : []),
  ];
  let record: number;
  if (existing) {
    const values = columns.map((k) => v[k] ?? null);
    await tx.query(
      `UPDATE ${resource} SET ${columns.map((k, i) => `${k}=$${i + 1}`).join(",")},updated_at=now() WHERE id=$${columns.length + 1}`,
      [...values, existing.id],
    );
    record = existing.id;
  } else {
    const names = [
      "org_id",
      ...columns,
      ...(resource === "tasks" ? ["created_by"] : []),
    ];
    const values = [
      org,
      ...columns.map((k) => v[k] ?? null),
      ...(resource === "tasks" ? [actor] : []),
    ];
    record = Number(
      (
        await tx.query(
          `INSERT INTO ${resource}(${names.join(",")}) VALUES(${values.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`,
          values,
        )
      ).rows[0].id,
    );
  }
  return (await readCrmRecords(tx, resource, 0, record))[0];
}
