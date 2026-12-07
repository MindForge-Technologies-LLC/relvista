import { parseCsv } from "@/lib/csv";
import { MAX_IMPORT_ROWS, matchColumns } from "@/lib/import";

/**
 * Turning a CSV of people into contacts.
 *
 * The companies import came first and this is deliberately its sibling: the
 * parser, the column matcher and the row cap are shared, so the two cannot
 * disagree about what a CSV is. What differs is the vocabulary and one
 * genuinely new problem — a contact usually names the company it works for,
 * as a string, and this product keys on ids.
 *
 * ## An unmatched company does not lose the person
 *
 * `contacts.company_id` is nullable, so a row whose company cannot be
 * matched is imported unlinked and reported, rather than refused. Somebody
 * whose account name is spelled differently in two systems is still
 * somebody you want in the CRM; the alternative is silently dropping the
 * rows that needed the most attention.
 *
 * Companies are never created from here. A contacts file is a list of
 * people, and inventing accounts from the spelling of a column is how a
 * workspace ends up with "Acme", "Acme Inc" and "ACME" as three customers.
 */

export type ContactField =
  | "name"
  | "email"
  | "title"
  | "phone"
  | "company"
  | "isPrimary";

/*
 * `name` is matched before `company` on purpose. In a contacts export the
 * person is "Name" or "Contact Name" and the account is "Company"; getting
 * that the wrong way round would file every person under their employer's
 * name, which reads as working until somebody looks.
 */
const ALIASES: Record<ContactField, string[]> = {
  name: [
    "name",
    "fullname",
    "contactname",
    "contact",
    "person",
    "firstnamelastname",
  ],
  email: ["email", "emailaddress", "workemail", "primaryemail", "e mail"],
  title: ["title", "jobtitle", "role", "position"],
  phone: ["phone", "phonenumber", "mobile", "mobilephone", "telephone", "tel"],
  company: [
    "company",
    "companyname",
    "account",
    "accountname",
    "organisation",
    "organization",
    "employer",
  ],
  isPrimary: [
    "primary",
    "isprimary",
    "primarycontact",
    "decisionmaker",
    "maincontact",
  ],
};

export type CompanyMatch =
  | { state: "none" }
  | { state: "matched"; id: number; name: string }
  | { state: "unknown"; label: string }
  | { state: "ambiguous"; label: string };

export type ContactImportRow = {
  /** The line in the file, counting the header as line 1. */
  line: number;
  name: string;
  email: string | null;
  title: string | null;
  phone: string | null;
  company: CompanyMatch;
  isPrimary: boolean;
  /** Somebody with this email address is already in the workspace. */
  duplicate: boolean;
  /**
   * The address belongs to a contact already in the workspace, and this is
   * its first appearance in the file — so it can update that contact.
   * (A second row with the same address in one file is never an update:
   * which of the two should win is not something to guess.)
   */
  existing: boolean;
  problems: string[];
};

export type ImportCompany = { id: number; name: string };

export type ContactImportReading = {
  columns: Partial<Record<ContactField, number>>;
  header: string[];
  rows: ContactImportRow[];
  fatal: string | null;
};

/*
 * Deliberately permissive. A strict address grammar rejects real mailboxes —
 * tagged addresses, new top-level domains, unicode local parts — and the
 * cost of letting an odd one through is a bounced email, while the cost of
 * refusing a real one is a contact nobody can find.
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TRUE_WORDS = new Set(["true", "yes", "y", "1", "primary", "x"]);

function matchCompany(raw: string, companies: ImportCompany[]): CompanyMatch {
  const label = raw.trim();
  if (label.length === 0) return { state: "none" };

  const lower = label.toLowerCase();
  const hits = companies.filter(
    (company) => company.name.toLowerCase() === lower,
  );

  if (hits.length === 1)
    return { state: "matched", id: hits[0]!.id, name: hits[0]!.name };
  // Two accounts with one name is not a reason to guess which employs them.
  if (hits.length > 1) return { state: "ambiguous", label };
  return { state: "unknown", label };
}

export function readContactImport(
  text: string,
  options: { companies: ImportCompany[]; existingEmails: string[] },
): ContactImportReading {
  const table = parseCsv(text);
  const header = table[0] ?? [];
  const columns = matchColumns<ContactField>(header, ALIASES);

  if (table.length === 0) {
    return { columns, header, rows: [], fatal: "That file is empty." };
  }
  if (columns.name === undefined) {
    return {
      columns,
      header,
      rows: [],
      fatal:
        "No name column. The first row has to name the columns, and one of " +
        "them has to be the person — “Name”, “Contact” or “Full name”.",
    };
  }

  const taken = new Set(
    options.existingEmails.map((email) => email.trim().toLowerCase()),
  );
  // The same address twice in one file is a duplicate too, and only the
  // first of them is an import.
  const seen = new Set<string>();

  const rows: ContactImportRow[] = [];

  for (let i = 1; i < table.length; i += 1) {
    const cells = table[i]!;
    const at = (field: ContactField) => {
      const index = columns[field];
      return index === undefined ? "" : (cells[index] ?? "").trim();
    };

    const problems: string[] = [];

    const name = at("name");
    if (name.length === 0) problems.push("No name.");
    if (name.length > 200) problems.push("The name is over 200 characters.");

    const rawEmail = at("email");
    let email: string | null = null;
    if (rawEmail.length > 0) {
      if (EMAIL.test(rawEmail)) email = rawEmail;
      else problems.push("That is not an email address.");
    }

    const title = at("title").slice(0, 120) || null;
    const phone = at("phone").slice(0, 60) || null;
    const company = matchCompany(at("company"), options.companies);
    const isPrimary = TRUE_WORDS.has(at("isPrimary").toLowerCase());

    const key = email?.toLowerCase() ?? "";
    // Only an address identifies a person. Two people genuinely called Sam
    // Lee at one customer is normal, so a name is not a duplicate test.
    const duplicate = key.length > 0 && (taken.has(key) || seen.has(key));
    const existing = key.length > 0 && taken.has(key) && !seen.has(key);
    if (key.length > 0) seen.add(key);

    rows.push({
      line: i + 1,
      name,
      email,
      title,
      phone,
      company,
      isPrimary,
      duplicate,
      existing,
      problems,
    });
  }

  return {
    columns,
    header,
    rows,
    fatal:
      rows.length > MAX_IMPORT_ROWS
        ? `That file has ${rows.length.toLocaleString("en-US")} rows. Import up to ${MAX_IMPORT_ROWS} at a time.`
        : null,
  };
}

/**
 * What to do with a row whose email is already in the workspace — Twenty's
 * "update existing records via import", from the comparison.
 *
 * - skip: leave the existing contact alone (the default, and the old one)
 * - create: import a second contact with the same address
 * - update: write the row's name, title, phone and account onto the existing
 *   contact; blank cells leave that field as it was
 */
export type DuplicateMode = "skip" | "create" | "update";

export function contactImportPlan(
  rows: ContactImportRow[],
  mode: DuplicateMode,
) {
  const valid = rows.filter((row) => row.problems.length === 0);
  if (mode === "create")
    return { create: valid, update: [] as ContactImportRow[] };
  return {
    create: valid.filter((row) => !row.duplicate),
    update: mode === "update" ? valid.filter((row) => row.existing) : [],
  };
}

/** The rows that will be created, given the duplicate setting. */
export function importableContacts(
  rows: ContactImportRow[],
  skipDuplicates: boolean,
) {
  return contactImportPlan(rows, skipDuplicates ? "skip" : "create").create;
}
