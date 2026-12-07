import { afterAll, beforeEach, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool, unscoped } from "@/lib/db/client";
import { createApiKey } from "@/lib/db/customer-api";
import { hashToken } from "@/lib/db/invitations";
import { crmApiRequest } from "@/lib/db/crm-api";
import {
  cleanLinkedin,
  companyProfile,
  contactProfile,
  revenueToMinor,
  saveCompanyProfile,
  saveContactProfile,
} from "@/lib/db/profiles";

/**
 * Profile fields (migration 0056): exact revenue, LinkedIn links only,
 * revision-guarded saves, viewers refused, and the same fields over the API.
 */

let org: number, user: number, company: number, contact: number;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Owner')`;
  org = Number(a!.org_id);
  user = Number(a!.user_id);
  const [c] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${org}, 'Northwind') RETURNING id`;
  company = Number(c!.id);
  const [p] = await migrator<{ id: string }[]>`
    INSERT INTO contacts (org_id, company_id, name) VALUES (${org}, ${company}, 'Ada') RETURNING id`;
  contact = Number(p!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("parses revenue exactly and accepts only LinkedIn links", () => {
  expect(revenueToMinor("2,500,000.5")).toBe("250000050");
  expect(revenueToMinor("100.25")).toBe("10025");
  expect(revenueToMinor("")).toBeNull();
  expect(revenueToMinor("1.234")).toBeUndefined();
  expect(cleanLinkedin("linkedin.com/company/northwind")).toBe("https://linkedin.com/company/northwind");
  expect(cleanLinkedin("http://www.linkedin.com/in/ada")).toBe("https://www.linkedin.com/in/ada");
  expect(cleanLinkedin("https://evil.example/linkedin.com/x")).toBeUndefined();
});

it("saves a company profile under its revision, and refuses a stale one", async () => {
  const before = (await companyProfile(org, company))!;
  const saved = await saveCompanyProfile(org, user, "owner", company, before.revision, {
    employees: "45",
    annualRevenue: "2500000.50",
    city: "Leeds",
    country: "UK",
    linkedinUrl: "linkedin.com/company/northwind",
    idealCustomer: true,
  });
  expect(saved.ok).toBe(true);
  expect(await companyProfile(org, company)).toMatchObject({
    employees: 45,
    annualRevenueMinor: "250000050",
    city: "Leeds",
    linkedinUrl: "https://linkedin.com/company/northwind",
    idealCustomer: true,
  });
  const stale = await saveCompanyProfile(org, user, "owner", company, before.revision, { city: "York" });
  expect(stale.ok).toBe(false);
  expect((await saveCompanyProfile(org, user, "viewer", company, before.revision + 1, {})).ok).toBe(false);
  expect((await saveCompanyProfile(org, user, "owner", company, before.revision + 1, { employees: "-3" })).ok).toBe(false);
});

it("saves a contact profile", async () => {
  const before = (await contactProfile(org, contact))!;
  expect((await saveContactProfile(org, user, "member", contact, before.revision, { city: "Paris", linkedinUrl: "" })).ok).toBe(true);
  expect(await contactProfile(org, contact)).toMatchObject({ city: "Paris", linkedinUrl: null });
});

it("reads and writes the profile fields over the CRM API", async () => {
  const key = await createApiKey(org, user, "Test", "write");
  if (!key.ok) throw new Error(key.error);
  const identity = (await unscoped.apiIdentity(await hashToken(key.token)))!;
  const created = await crmApiRequest(identity, "companies", "POST", undefined,
    { name: "Contoso", employees: 12, annual_revenue_minor: 150000, ideal_customer: true, linkedin_url: "https://linkedin.com/company/contoso" }, "k1");
  expect(created.status).toBe(201);
  expect((created as { data: Record<string, unknown> }).data).toMatchObject({ employees: 12, ideal_customer: true });
  const bad = await crmApiRequest(identity, "companies", "POST", undefined, { name: "Bad", linkedin_url: "https://example.com" }, "k2");
  expect(bad.status).toBe(400);
});
