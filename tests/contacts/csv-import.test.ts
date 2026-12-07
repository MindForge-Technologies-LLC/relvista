import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/csv";
import {
  importableContacts,
  readContactImport,
  type ImportCompany,
} from "@/lib/import-contacts";

/**
 * Reading a CSV of people.
 *
 * The parser is shared with the companies import and tested there. What is
 * new here is the company column: a string that has to become an id, or
 * honestly fail to.
 */

const COMPANIES: ImportCompany[] = [
  { id: 1, name: "Northwind" },
  { id: 2, name: "Contoso" },
  // Two accounts with one name, which is why a name is not an identifier.
  { id: 3, name: "Contoso" },
];

const read = (text: string, emails: string[] = []) =>
  readContactImport(text, { companies: COMPANIES, existingEmails: emails });

describe("reading the columns", () => {
  it("does not confuse the person with their employer", () => {
    /*
     * "Name" is the person and "Company" is the account. Getting these the
     * wrong way round files everybody under their employer's name and reads
     * as working until somebody looks.
     */
    const { rows, columns } = read("Name,Company\nDana Whitfield,Northwind");
    expect(columns.name).toBe(0);
    expect(columns.company).toBe(1);
    expect(rows[0]!.name).toBe("Dana Whitfield");
    expect(rows[0]!.company).toEqual({ state: "matched", id: 1, name: "Northwind" });
  });

  it("reads the headings other CRMs write", () => {
    const { columns } = read(
      "Full Name,Work Email,Job Title,Mobile Phone,Account Name,Primary Contact\nA,a@b.test,VP,123,Northwind,yes",
    );
    expect(columns).toEqual({
      name: 0, email: 1, title: 2, phone: 3, company: 4, isPrimary: 5,
    });
  });

  it("refuses a file with no name column", () => {
    const result = read("Email,Company\na@b.test,Northwind");
    expect(result.fatal).toMatch(/No name column/);
    expect(result.rows).toEqual([]);
  });
});

describe("the company column", () => {
  it("imports the person unlinked when the account is unknown", () => {
    // contacts.company_id is nullable. Somebody whose account is spelled
    // differently in two systems is still somebody you want in the CRM.
    const [row] = read("Name,Company\nDana,Initech").rows;
    expect(row!.company).toEqual({ state: "unknown", label: "Initech" });
    expect(row!.problems).toEqual([]);
    expect(importableContacts([row!], true)).toHaveLength(1);
  });

  it("refuses to guess between two accounts of the same name", () => {
    const [row] = read("Name,Company\nDana,Contoso").rows;
    expect(row!.company).toEqual({ state: "ambiguous", label: "Contoso" });
    // Still imported, still unlinked: losing the person helps nobody.
    expect(row!.problems).toEqual([]);
  });

  it("is blank rather than unknown when the column is empty", () => {
    const [row] = read("Name,Company\nDana,").rows;
    expect(row!.company).toEqual({ state: "none" });
  });

  it("ignores case when matching", () => {
    const [row] = read("Name,Company\nDana,NORTHWIND").rows;
    expect(row!.company).toMatchObject({ state: "matched", id: 1 });
  });
});

describe("the fields", () => {
  it("reports a row with no name rather than importing a blank person", () => {
    const [row] = read("Name,Email\n,a@b.test").rows;
    expect(row!.problems).toContain("No name.");
    expect(importableContacts([row!], true)).toEqual([]);
  });

  it("rejects something that is not an address, and keeps odd real ones", () => {
    const rows = read(
      ["Name,Email", "A,not-an-email", "B,sam+crm@acme.co.uk", "C,"].join("\n"),
    ).rows;
    expect(rows[0]!.problems).toContain("That is not an email address.");
    // A tagged address is a real mailbox; refusing it loses a contact.
    expect(rows[1]!.email).toBe("sam+crm@acme.co.uk");
    expect(rows[2]!.email).toBeNull();
    expect(rows[2]!.problems).toEqual([]);
  });

  it("reads the ways a spreadsheet says yes", () => {
    const rows = read(
      ["Name,Primary", "A,yes", "B,TRUE", "C,1", "D,x", "E,no", "F,"].join("\n"),
    ).rows;
    expect(rows.map((r) => r.isPrimary)).toEqual([true, true, true, true, false, false]);
  });

  it("numbers rows by their line in the file", () => {
    const rows = read("Name\nA\nB").rows;
    expect(rows.map((r) => r.line)).toEqual([2, 3]);
  });
});

describe("duplicates", () => {
  it("is an address already in the workspace", () => {
    const [row] = read("Name,Email\nDana,DANA@acme.test", ["dana@acme.test"]).rows;
    expect(row!.duplicate).toBe(true);
    expect(importableContacts([row!], true)).toEqual([]);
    expect(importableContacts([row!], false)).toHaveLength(1);
  });

  it("is the second of two identical addresses in one file", () => {
    const rows = read("Name,Email\nA,x@y.test\nB,x@y.test").rows;
    expect(rows.map((r) => r.duplicate)).toEqual([false, true]);
  });

  it("is never a name", () => {
    /*
     * Two people called Sam Lee at one customer is ordinary. Only an
     * address identifies somebody, so a row without one is never a
     * duplicate however familiar the name looks.
     */
    const rows = read("Name\nSam Lee\nSam Lee").rows;
    expect(rows.every((r) => r.duplicate === false)).toBe(true);
  });
});

describe("a file this product exported", () => {
  it("round-trips, including a comma in the account name", () => {
    const exported = toCsv([
      ["Name", "Email", "Title", "Phone", "Company"],
      ["Dana Whitfield", "dana@northwind.test", "VP Revenue", "+1 555 0100", "Northwind"],
      ["-Marcus Oyelaran", "", "Head of IT", "", ""],
    ]);

    const { rows, fatal } = read(exported);
    expect(fatal).toBeNull();
    expect(rows[0]).toMatchObject({
      name: "Dana Whitfield",
      email: "dana@northwind.test",
      title: "VP Revenue",
      company: { state: "matched", id: 1 },
      problems: [],
    });
    // The leading hyphen survived the formula guard in both directions.
    expect(rows[1]!.name).toBe("-Marcus Oyelaran");
    expect(rows[1]!.company).toEqual({ state: "none" });
  });
});
