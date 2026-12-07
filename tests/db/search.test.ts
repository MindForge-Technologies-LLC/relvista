import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { createCompany } from "@/lib/db/companies";
import { listOpenStages } from "@/lib/db/org";
import { searchAll } from "@/lib/db/search";

/**
 * The command menu's search.
 *
 * It replaced an in-browser filter over whatever the current screen had
 * loaded, so the tests worth having are the ones that filter could never
 * pass: finding a contact, finding a company by its owner's name, and not
 * finding either across a tenancy boundary.
 */

let acme: number;
let acmeRep: number;
let other: number;
let stageId: number;

const BASE = {
  segment: "Enterprise",
  logoUrl: null,
  dealLabel: "New Logo",
  interactionDate: null,
  interactionLabel: null,
};

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'nadia@acme.test', 'Nadia Oyelaran')`;
  acme = Number(a!.org_id);
  acmeRep = Number(a!.user_id);

  const [b] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);
  await asOrg(other, (tx) => tx`SELECT app_seed_default_pipeline(${other})`);
  stageId = (await listOpenStages(acme))[0]!.id;

  await createCompany(acme, acmeRep, {
    ...BASE,
    name: "Northwind Traders",
    ownerId: acmeRep,
    pipelineValueMinor: 500_000_00,
    openDeals: 1,
    winProbability: 60,
    stageId,
  });
  await createCompany(acme, acmeRep, {
    ...BASE,
    name: "Contoso",
    ownerId: null,
    pipelineValueMinor: 10_000_00,
    openDeals: 1,
    winProbability: 20,
    stageId,
  });

  await asOrg(
    acme,
    (tx) => tx`
      INSERT INTO contacts (org_id, company_id, name, email, title, is_primary)
      VALUES (${acme},
              (SELECT id FROM companies WHERE name = 'Northwind Traders'),
              'Priya Raman', 'priya@northwind.test', 'VP Operations', true)`,
  );
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("searching", () => {
  it("shows the largest accounts and nothing else for an empty query", async () => {
    const results = await searchAll(acme, "");

    expect(results.companies.map((c) => c.name)).toEqual([
      "Northwind Traders",
      "Contoso",
    ]);
    // Not padded with arbitrary contacts and deals: with no term, this is a
    // shortlist rather than a dump of three tables.
    expect(results.contacts).toHaveLength(0);
    expect(results.deals).toHaveLength(0);
  });

  it("finds a company by name, case-insensitively", async () => {
    const results = await searchAll(acme, "northwind");
    expect(results.companies.map((c) => c.name)).toEqual(["Northwind Traders"]);
  });

  it("finds a company by its owner's name", async () => {
    // The row renders the owner, but the client-side filter only ever
    // matched the fields it was handed.
    const results = await searchAll(acme, "Oyelaran");
    expect(results.companies.map((c) => c.name)).toEqual(["Northwind Traders"]);
  });

  it("finds a contact by email and carries its account", async () => {
    const results = await searchAll(acme, "priya@northwind");

    expect(results.contacts).toHaveLength(1);
    expect(results.contacts[0]!.name).toBe("Priya Raman");
    expect(results.contacts[0]!.companyName).toBe("Northwind Traders");
  });

  it("finds a deal and reports its stage and account", async () => {
    const results = await searchAll(acme, "New Logo");

    expect(results.deals.length).toBeGreaterThan(0);
    const deal = results.deals.find((d) => d.companyName === "Northwind Traders");
    expect(deal).toBeDefined();
    expect(deal!.stageName).toBe("Discovery");
    expect(deal!.valueMinor).toBe(500_000_00);
  });

  it("treats a wildcard as a literal character", async () => {
    // Unescaped, '%' matches everything and '_' matches any single
    // character, so a search box would answer a typo with the whole table.
    expect((await searchAll(acme, "%")).companies).toHaveLength(0);
    expect((await searchAll(acme, "_")).companies).toHaveLength(0);
    expect((await searchAll(acme, "Contos_")).companies).toHaveLength(0);
  });

  it("returns nothing for another organisation's rows", async () => {
    const results = await searchAll(other, "Northwind");

    expect(results.companies).toHaveLength(0);
    expect(results.contacts).toHaveLength(0);
    expect(results.deals).toHaveLength(0);
  });
});
