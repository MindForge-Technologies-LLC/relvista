import { afterAll, beforeEach, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool, unscoped } from "@/lib/db/client";
import { saveWorkTask } from "@/lib/db/work-management";
import { contactDetail } from "@/lib/db/contact-management";
import { createApiKey } from "@/lib/db/customer-api";
import { hashToken } from "@/lib/db/invitations";
import { crmApiRequest } from "@/lib/db/crm-api";

/**
 * Tasks about a person (migration 0058): the contact must belong to the
 * task's account, callers that do not mention the contact leave it alone,
 * and the contact's page lists the task.
 */

let org: number, user: number, northwind: number, contoso: number, ada: number, bob: number;

const TASK = {
  title: "Call back",
  description: "",
  teamId: null,
  sprintId: null,
  assigneeId: null,
  dueOn: null,
  priority: "normal" as const,
  status: "todo" as const,
};

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Owner')`;
  org = Number(a!.org_id);
  user = Number(a!.user_id);
  const cs = await migrator<{ id: string; name: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${org}, 'Northwind'), (${org}, 'Contoso') RETURNING id, name`;
  northwind = Number(cs.find((c) => c.name === "Northwind")!.id);
  contoso = Number(cs.find((c) => c.name === "Contoso")!.id);
  const ps = await migrator<{ id: string; name: string }[]>`
    INSERT INTO contacts (org_id, company_id, name) VALUES (${org}, ${northwind}, 'Ada'), (${org}, ${contoso}, 'Bob') RETURNING id, name`;
  ada = Number(ps.find((p) => p.name === "Ada")!.id);
  bob = Number(ps.find((p) => p.name === "Bob")!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("links a task to a contact at its account and lists it on the contact", async () => {
  const saved = await saveWorkTask(org, user, { ...TASK, companyId: northwind, contactId: ada });
  expect(saved.ok).toBe(true);
  const detail = await contactDetail(org, ada);
  expect(detail!.tasks.map((t) => t.title)).toEqual(["Call back"]);
});

it("refuses a contact from another account", async () => {
  const saved = await saveWorkTask(org, user, { ...TASK, companyId: northwind, contactId: bob });
  expect(saved).toEqual({ ok: false, error: "Choose a contact from this account." });
});

it("keeps the contact when a caller does not mention it, and clears it on null", async () => {
  const saved = await saveWorkTask(org, user, { ...TASK, companyId: northwind, contactId: ada });
  if (!saved.ok) throw new Error(saved.error);
  const [t] = await migrator<{ revision: number }[]>`SELECT revision FROM tasks WHERE id = ${saved.id}`;
  await saveWorkTask(org, user, { ...TASK, title: "Renamed", companyId: northwind }, { id: saved.id, revision: t!.revision });
  const [after] = await migrator<{ contact_id: string | null; revision: number }[]>`
    SELECT contact_id, revision FROM tasks WHERE id = ${saved.id}`;
  expect(after!.contact_id).toBe(String(ada));
  await saveWorkTask(org, user, { ...TASK, companyId: northwind, contactId: null }, { id: saved.id, revision: after!.revision });
  const [cleared] = await migrator<{ contact_id: string | null }[]>`SELECT contact_id FROM tasks WHERE id = ${saved.id}`;
  expect(cleared!.contact_id).toBeNull();
});

it("accepts contact_id over the API with the same rule", async () => {
  const key = await createApiKey(org, user, "Test", "write");
  if (!key.ok) throw new Error(key.error);
  const identity = (await unscoped.apiIdentity(await hashToken(key.token)))!;
  const ok = await crmApiRequest(identity, "tasks", "POST", undefined, { title: "Email", company_id: northwind, contact_id: ada }, "t1");
  expect(ok.status).toBe(201);
  const bad = await crmApiRequest(identity, "tasks", "POST", undefined, { title: "Email", company_id: northwind, contact_id: bob }, "t2");
  expect(bad.status).toBe(400);
});
