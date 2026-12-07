import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool, unscoped } from "@/lib/db/client";
import { createApiKey } from "@/lib/db/customer-api";
import { hashToken } from "@/lib/db/invitations";
import { crmApiRequest } from "@/lib/db/crm-api";
import { bulkUpdateRecords } from "@/lib/db/bulk-records";
let org: number, user: number, rival: number;
beforeEach(async () => {
  await truncateAll();
  const [a] =
    await app`SELECT * FROM app_signup('CRM','crm','owner@example.test','Owner')`;
  org = Number(a.org_id);
  user = Number(a.user_id);
  const [b] =
    await app`SELECT * FROM app_signup('Rival','rival','rival@example.test','Rival')`;
  rival = Number(b.org_id);
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
async function identity(profile: "write" | "read" | "intake" = "write") {
  const key = await createApiKey(org, user, "Test", profile);
  if (!key.ok) throw Error(key.error);
  return (await unscoped.apiIdentity(await hashToken(key.token)))!;
}
it("enforces scopes and tenant isolation", async () => {
  const read = await identity("read");
  expect(
    (
      await crmApiRequest(
        read,
        "companies",
        "POST",
        undefined,
        { name: "No" },
        "a",
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await crmApiRequest(
        await identity("intake"),
        "companies",
        "GET",
        undefined,
        null,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await crmApiRequest(
        { ...read, orgId: rival },
        "companies",
        "GET",
        undefined,
        null,
      )
    ).status,
  ).toBe(401);
});
it("deduplicates concurrent creates, enforces revisions and soft archives", async () => {
  const key = await identity();
  const results = await Promise.all([
    crmApiRequest(
      key,
      "companies",
      "POST",
      undefined,
      { name: "Acme" },
      "create",
    ),
    crmApiRequest(
      key,
      "companies",
      "POST",
      undefined,
      { name: "Acme" },
      "create",
    ),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  const row = (await asOrg(org, (tx) => tx`SELECT * FROM companies`))[0];
  expect(
    (
      await crmApiRequest(
        key,
        "companies",
        "POST",
        undefined,
        { name: "Other" },
        "create",
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await crmApiRequest(
        key,
        "companies",
        "PATCH",
        Number(row.id),
        { revision: 2, name: "Stale" },
        "stale",
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await crmApiRequest(
        key,
        "companies",
        "PATCH",
        Number(row.id),
        { revision: 1, name: "New" },
        "edit",
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await crmApiRequest(
        key,
        "companies",
        "DELETE",
        Number(row.id),
        { revision: 2 },
        "archive",
      )
    ).status,
  ).toBe(200);
  expect(
    (await asOrg(org, (tx) => tx`SELECT deleted_at FROM companies`))[0]
      .deleted_at,
  ).toBeTruthy();
});
it("creates contacts, exact-cent deals and tasks, recording stage changes", async () => {
  const key = await identity();
  await crmApiRequest(
    key,
    "companies",
    "POST",
    undefined,
    { name: "Acme" },
    "c",
  );
  const company = Number(
    (await asOrg(org, (tx) => tx`SELECT id FROM companies`))[0].id,
  );
  await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
  const stages = await asOrg(
    org,
    (tx) => tx`SELECT id,outcome FROM pipeline_stages ORDER BY position`,
  );
  const stage = Number(stages[0].id),
    won = Number(stages.find((s) => s.outcome === "won")!.id);
  expect(
    (
      await crmApiRequest(
        key,
        "contacts",
        "POST",
        undefined,
        { name: "Buyer", company_id: company, email: "buyer@example.test" },
        "contact",
      )
    ).status,
  ).toBe(201);
  expect(
    (
      await crmApiRequest(
        key,
        "deals",
        "POST",
        undefined,
        {
          name: "Sale",
          company_id: company,
          stage_id: stage,
          value_minor: 1051,
        },
        "deal",
      )
    ).status,
  ).toBe(201);
  const d = (await asOrg(org, (tx) => tx`SELECT * FROM deals`))[0];
  expect(String(d.value_minor)).toBe("1051");
  expect(
    (
      await crmApiRequest(
        key,
        "deals",
        "PATCH",
        Number(d.id),
        { revision: 1, stage_id: won },
        "won",
      )
    ).status,
  ).toBe(200);
  expect(
    (await asOrg(org, (tx) => tx`SELECT closed_at FROM deals`))[0].closed_at,
  ).toBeTruthy();
  expect(
    (
      await crmApiRequest(
        key,
        "tasks",
        "POST",
        undefined,
        {
          title: "Call",
          company_id: company,
          deal_id: Number(d.id),
          status: "done",
        },
        "task",
      )
    ).status,
  ).toBe(201);
  expect(
    (await asOrg(org, (tx) => tx`SELECT completed_at FROM tasks`))[0]
      .completed_at,
  ).toBeTruthy();
  expect(
    (
      await crmApiRequest(
        key,
        "deals",
        "PATCH",
        Number(d.id),
        { revision: 2, value_minor: 10.5 },
        "float",
      )
    ).status,
  ).toBe(400);
});
it("rolls back the entire bulk batch when a later row is stale", async () => {
  const rows = await asOrg(
    org,
    (tx) =>
      tx`INSERT INTO companies(org_id,name) VALUES(${org},'One'),(${org},'Two') RETURNING id,revision`,
  );
  await asOrg(
    org,
    (tx) => tx`UPDATE companies SET name='Changed' WHERE id=${rows[1].id}`,
  );
  const records = rows.map((r) => ({
    id: Number(r.id),
    revision: Number(r.revision),
  }));
  expect(
    (
      await bulkUpdateRecords(
        org,
        user,
        "companies",
        records,
        "segment",
        "Gold",
      )
    ).ok,
  ).toBe(false);
  expect(
    await asOrg(org, (tx) => tx`SELECT id FROM companies WHERE segment='Gold'`),
  ).toHaveLength(0);
  records[1].revision++;
  expect(
    (
      await bulkUpdateRecords(
        org,
        user,
        "companies",
        records,
        "segment",
        "Gold",
      )
    ).ok,
  ).toBe(true);
  expect(
    (
      await bulkUpdateRecords(
        rival,
        user,
        "companies",
        records,
        "segment",
        "Bad",
      )
    ).ok,
  ).toBe(false);
});
