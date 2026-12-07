import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { companyChoices } from "@/lib/db/companies";
import { contactEmails, importContacts, listContacts } from "@/lib/db/contacts";
import { listNotifications } from "@/lib/db/notifications";

/**
 * Importing a file of people.
 *
 * The parsing half is covered in `tests/contacts/csv-import.test.ts`. This
 * is the half that writes, and the thing it has to get right that the
 * companies import did not is the link: a company id that does not belong
 * to this tenant must cost one link, not the whole file.
 */

let acme: number;
let acmeUser: number;
let globex: number;
let globexUser: number;
let northwind: number;

const ROW = {
  email: null,
  title: null,
  phone: null,
  companyId: null,
  isPrimary: false,
};

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeUser = Number(a!.user_id);

  const [g] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Globex', 'globex', 'rep@globex.test', 'Globex Rep')`;
  globex = Number(g!.org_id);
  globexUser = Number(g!.user_id);

  const [c] = await asOrg(acme, (tx) => tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`);
  northwind = Number(c!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("importing contacts", () => {
  it("writes every row and reports what was linked", async () => {
    const result = await importContacts(acme, acmeUser, [
      { ...ROW, name: "Dana Whitfield", email: "dana@northwind.test", companyId: northwind },
      { ...ROW, name: "Marcus Oyelaran" },
    ]);

    expect(result).toEqual({ imported: 2, linked: 1 });

    const contacts = await listContacts(acme);
    expect(contacts.map((c) => c.name).sort()).toEqual([
      "Dana Whitfield",
      "Marcus Oyelaran",
    ]);
  });

  it("keeps the fields it was given", async () => {
    await importContacts(acme, acmeUser, [
      {
        name: "Dana Whitfield",
        email: "dana@northwind.test",
        title: "VP Revenue",
        phone: "+1 555 0100",
        companyId: northwind,
        isPrimary: true,
      },
    ]);

    const [row] = await asOrg(acme, (tx) => tx<{
      email: string; title: string; phone: string; is_primary: boolean; company_id: string;
    }[]>`SELECT email, title, phone, is_primary, company_id FROM contacts`);

    expect(row).toMatchObject({
      email: "dana@northwind.test",
      title: "VP Revenue",
      phone: "+1 555 0100",
      is_primary: true,
    });
    expect(Number(row!.company_id)).toBe(northwind);
  });

  it("costs one link, not the file, when the company is another tenant's", async () => {
    const [theirs] = await asOrg(globex, (tx) => tx<{ id: string }[]>`
      INSERT INTO companies (org_id, name) VALUES (${globex}, 'Initech') RETURNING id`);

    /*
     * A foreign key does not consult a policy, so without the check this
     * would either file the person under a stranger's account or abort the
     * whole import on a constraint error. It does neither.
     */
    const result = await importContacts(acme, acmeUser, [
      { ...ROW, name: "Dana", companyId: Number(theirs!.id) },
      { ...ROW, name: "Marcus", companyId: northwind },
    ]);

    expect(result).toEqual({ imported: 2, linked: 1 });

    const rows = await asOrg(acme, (tx) => tx<{ name: string; company_id: string | null }[]>`
      SELECT name, company_id FROM contacts ORDER BY name`);
    expect(rows.find((r) => r.name === "Dana")!.company_id).toBeNull();
    expect(Number(rows.find((r) => r.name === "Marcus")!.company_id)).toBe(northwind);
  });

  it("raises one notification for the batch, not one per person", async () => {
    await importContacts(acme, acmeUser, [
      { ...ROW, name: "A" },
      { ...ROW, name: "B" },
      { ...ROW, name: "C" },
    ]);

    const notifications = await listNotifications(acme, acmeUser);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.message).toBe("imported 3 contacts");
    expect(notifications[0]!.companyId).toBeNull();
  });

  it("names the person when only one was imported", async () => {
    await importContacts(acme, acmeUser, [{ ...ROW, name: "Dana Whitfield" }]);
    const [notification] = await listNotifications(acme, acmeUser);
    expect(notification!.message).toBe("imported Dana Whitfield");
  });

  it("does nothing, and says so, for an empty list", async () => {
    expect(await importContacts(acme, acmeUser, [])).toEqual({ imported: 0, linked: 0 });
    expect(await listNotifications(acme, acmeUser)).toEqual([]);
  });

  it("keeps an import inside the organisation that ran it", async () => {
    await importContacts(acme, acmeUser, [{ ...ROW, name: "Dana" }]);

    expect(await listContacts(globex)).toEqual([]);
    expect(await listNotifications(globex, globexUser)).toEqual([]);

    const all = await migrator<{ org_id: string }[]>`SELECT org_id FROM contacts`;
    expect(all.map((r) => Number(r.org_id))).toEqual([acme]);
  });
});

describe("what the preview reads", () => {
  it("lists the addresses already taken, living ones only", async () => {
    await importContacts(acme, acmeUser, [
      { ...ROW, name: "Dana", email: "dana@northwind.test" },
      { ...ROW, name: "Marcus", email: "marcus@contoso.test" },
      // No address: nothing to collide with, so nothing to report.
      { ...ROW, name: "Priya" },
    ]);

    expect((await contactEmails(acme)).sort()).toEqual([
      "dana@northwind.test",
      "marcus@contoso.test",
    ]);

    await asOrg(acme, (tx) => tx`UPDATE contacts SET deleted_at = now() WHERE name = 'Dana'`);
    // A removed contact has given its address back.
    expect(await contactEmails(acme)).toEqual(["marcus@contoso.test"]);
  });

  it("offers this workspace's accounts and no others", async () => {
    await asOrg(globex, (tx) => tx`
      INSERT INTO companies (org_id, name) VALUES (${globex}, 'Initech')`);

    expect(await companyChoices(acme)).toEqual([{ id: northwind, name: "Northwind" }]);
    expect((await companyChoices(globex)).map((c) => c.name)).toEqual(["Initech"]);
  });

  it("does not leak another workspace's contact addresses", async () => {
    await importContacts(acme, acmeUser, [
      { ...ROW, name: "Dana", email: "dana@northwind.test" },
    ]);
    expect(await contactEmails(globex)).toEqual([]);
  });
});
