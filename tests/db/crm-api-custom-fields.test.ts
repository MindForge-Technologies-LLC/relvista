import { afterAll, beforeEach, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool, unscoped } from "@/lib/db/client";
import { createApiKey } from "@/lib/db/customer-api";
import { hashToken } from "@/lib/db/invitations";
import { crmApiRequest } from "@/lib/db/crm-api";
import { createCustomField } from "@/lib/db/custom-fields";

/**
 * Custom fields through the CRM API: readable by id, writable in the same
 * transaction as the record, validated by type, and never reachable across
 * workspaces.
 */

let org: number, user: number, rival: number, rivalUser: number;
let tier: number, renewal: number;

beforeEach(async () => {
  await truncateAll();
  const [a] =
    await app`SELECT * FROM app_signup('CRM','crm','owner@example.test','Owner')`;
  org = Number(a.org_id);
  user = Number(a.user_id);
  const [b] =
    await app`SELECT * FROM app_signup('Rival','rival','rival@example.test','Rival')`;
  rival = Number(b.org_id);
  rivalUser = Number(b.user_id);
  await createCustomField(org, user, "companies", "Tier", "choice", ["Gold", "Silver"]);
  await createCustomField(org, user, "companies", "Renewal", "date", []);
  const fields = await migrator<{ id: string; name: string }[]>`
    SELECT id, name FROM custom_fields WHERE org_id = ${org} ORDER BY id`;
  tier = Number(fields.find((f) => f.name === "Tier")!.id);
  renewal = Number(fields.find((f) => f.name === "Renewal")!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

async function key(orgId = org, userId = user) {
  const created = await createApiKey(orgId, userId, "Test", "write");
  if (!created.ok) throw Error(created.error);
  return (await unscoped.apiIdentity(await hashToken(created.token)))!;
}

it("creates a record with custom values and reads them back by field id", async () => {
  const identity = await key();
  const created = await crmApiRequest(
    identity,
    "companies",
    "POST",
    undefined,
    { name: "Acme", custom_fields: { [tier]: "Gold", [renewal]: "2027-03-01" } },
    "create-acme",
  );
  expect(created.status).toBe(201);
  const data = (created as { data: Record<string, unknown> }).data;
  expect(data.custom_fields).toEqual({
    [String(tier)]: "Gold",
    [String(renewal)]: "2027-03-01",
  });

  const listed = await crmApiRequest(identity, "companies", "GET", undefined, null);
  const rows = (listed as { data: Record<string, unknown>[] }).data;
  expect(rows[0]!.custom_fields).toEqual(data.custom_fields);
});

it("rejects an invalid value and rolls back the whole record", async () => {
  const identity = await key();
  const result = await crmApiRequest(
    identity,
    "companies",
    "POST",
    undefined,
    { name: "Bad", custom_fields: { [tier]: "Platinum" } },
    "create-bad",
  );
  expect(result.status).toBe(400);
  expect(
    await migrator`SELECT id FROM companies WHERE org_id = ${org} AND name = 'Bad'`,
  ).toHaveLength(0);
});

it("updates custom values under the record's revision", async () => {
  const identity = await key();
  const created = (await crmApiRequest(
    identity,
    "companies",
    "POST",
    undefined,
    { name: "Acme" },
    "c1",
  )) as { data: { id: string; revision: number } };
  const id = Number(created.data.id);
  const stale = await crmApiRequest(
    identity,
    "companies",
    "PATCH",
    id,
    { revision: created.data.revision + 5, custom_fields: { [tier]: "Silver" } },
    "p0",
  );
  expect(stale.status).toBe(409);
  const ok = await crmApiRequest(
    identity,
    "companies",
    "PATCH",
    id,
    { revision: created.data.revision, custom_fields: { [tier]: "Silver" } },
    "p1",
  );
  expect(ok.status).toBe(200);
  expect(
    (ok as { data: { custom_fields: Record<string, unknown> } }).data
      .custom_fields,
  ).toEqual({ [String(tier)]: "Silver" });
});

it("refuses another workspace's field ids and fields on tasks", async () => {
  const theirs = await key(rival, rivalUser);
  const leaked = await crmApiRequest(
    theirs,
    "companies",
    "POST",
    undefined,
    { name: "Rival Co", custom_fields: { [tier]: "Gold" } },
    "r1",
  );
  expect(leaked.status).toBe(400);
  expect(
    await migrator`SELECT id FROM custom_field_values WHERE org_id = ${rival}`,
  ).toHaveLength(0);

  const task = await crmApiRequest(
    await key(),
    "tasks",
    "POST",
    undefined,
    { title: "Call", custom_fields: {} },
    "t1",
  );
  expect(task.status).toBe(400);
});
