import { afterAll, beforeEach, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { updateContactsByEmail } from "@/lib/db/contacts";
import { contactImportPlan, readContactImport } from "@/lib/import-contacts";

/**
 * "Update existing records via import" (from the Twenty comparison): a row
 * whose email is already a contact updates it instead of being skipped or
 * duplicated. Blank cells keep what was there, a second row with the same
 * address in one file is never an update, and other workspaces are untouched.
 */

let org: number, user: number, rival: number, northwind: number;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Owner')`;
  org = Number(a!.org_id);
  user = Number(a!.user_id);
  const [r] = await app<{ org_id: string }[]>`SELECT org_id FROM app_signup('Rival', 'rival', 'owner@rival.test', 'Rival')`;
  rival = Number(r!.org_id);
  const [c] = await migrator<{ id: string }[]>`INSERT INTO companies (org_id, name) VALUES (${org}, 'Northwind') RETURNING id`;
  northwind = Number(c!.id);
  await migrator`INSERT INTO contacts (org_id, name, email, title, phone) VALUES (${org}, 'Ada L', 'ada@x.test', 'CTO', '111')`;
  await migrator`INSERT INTO contacts (org_id, name, email, title) VALUES (${rival}, 'Ada Elsewhere', 'ada@x.test', 'Theirs')`;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

const CSV = "Name,Email,Title,Phone,Company\nAda Lovelace,ADA@x.test,,222,Northwind\nNew Person,new@x.test,Rep,,\nAda Again,ada@x.test,CEO,,";

it("plans updates for existing addresses, creates new ones, and never updates twice", () => {
  const reading = readContactImport(CSV, { companies: [{ id: northwind, name: "Northwind" }], existingEmails: ["ada@x.test"] });
  const skip = contactImportPlan(reading.rows, "skip");
  expect(skip.create.map((r) => r.name)).toEqual(["New Person"]);
  expect(skip.update).toEqual([]);
  const update = contactImportPlan(reading.rows, "update");
  expect(update.update.map((r) => r.name)).toEqual(["Ada Lovelace"]);
  expect(update.create.map((r) => r.name)).toEqual(["New Person"]);
  expect(contactImportPlan(reading.rows, "create").create).toHaveLength(3);
});

it("updates only provided fields, links the account, and stays in its workspace", async () => {
  const changed = await updateContactsByEmail(org, user, [
    { name: "Ada Lovelace", email: "ADA@x.test", title: null, phone: "222", companyId: northwind, isPrimary: false },
  ]);
  expect(changed).toBe(1);
  const [mine] = await migrator<{ name: string; title: string; phone: string; company_id: string }[]>`
    SELECT name, title, phone, company_id FROM contacts WHERE org_id = ${org}`;
  expect(mine).toEqual({ name: "Ada Lovelace", title: "CTO", phone: "222", company_id: String(northwind) });
  const [theirs] = await migrator<{ name: string }[]>`SELECT name FROM contacts WHERE org_id = ${rival}`;
  expect(theirs!.name).toBe("Ada Elsewhere");
});
