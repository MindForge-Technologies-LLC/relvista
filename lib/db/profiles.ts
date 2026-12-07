import "server-only";
import { withOrg } from "./client";
import { billingWriteError } from "./billing";

/**
 * Profile fields on accounts and people (migration 0056, from the Twenty
 * comparison): size, LinkedIn, location, annual revenue and the "ideal
 * customer" flag on a company; LinkedIn and city on a person.
 *
 * Saved separately from the main company and contact forms, but under the
 * same record revision — so a profile save after someone else's edit is
 * refused as a conflict rather than silently landing on a stale record.
 */

export type CompanyProfile = {
  employees: number | null;
  linkedinUrl: string | null;
  city: string | null;
  country: string | null;
  /** Exact minor units, as a string (bigint). */
  annualRevenueMinor: string | null;
  idealCustomer: boolean;
  revision: number;
};

export type ContactProfile = {
  linkedinUrl: string | null;
  city: string | null;
  revision: number;
};

const LINKEDIN = /^https:\/\/([a-z]+\.)?linkedin\.com\/\S{1,280}$/;

export function cleanText(value: unknown, max: number): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!v) return null;
  return v.length <= max ? v : undefined;
}

export function cleanLinkedin(value: unknown): string | null | undefined {
  const v = cleanText(value, 300);
  if (v === undefined || v === null) return v;
  const url = /^https?:\/\//.test(v) ? v.replace(/^http:/, "https:") : `https://${v}`;
  return LINKEDIN.test(url) ? url : undefined;
}

/** "12,500.50" or "12500" → minor units as a string; null when blank. */
export function revenueToMinor(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  const v = String(value).replace(/[,\s$]/g, "");
  const m = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(v);
  if (!m) return undefined;
  return (BigInt(m[1]!) * BigInt(100) + BigInt((m[2] ?? "").padEnd(2, "0") || "0")).toString();
}

export async function companyProfile(org: number, id: number): Promise<CompanyProfile | null> {
  return withOrg(org, async (tx) => {
    const row = (
      await tx.query<{
        employees: number | null;
        linkedin_url: string | null;
        city: string | null;
        country: string | null;
        annual_revenue_minor: string | null;
        ideal_customer: boolean;
        revision: number;
      }>(
        `SELECT employees, linkedin_url, city, country, annual_revenue_minor::text, ideal_customer, revision
           FROM companies WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      )
    ).rows[0];
    return row
      ? {
          employees: row.employees,
          linkedinUrl: row.linkedin_url,
          city: row.city,
          country: row.country,
          annualRevenueMinor: row.annual_revenue_minor,
          idealCustomer: row.ideal_customer,
          revision: row.revision,
        }
      : null;
  });
}

type Result = { ok: true; revision: number } | { ok: false; error: string };

export async function saveCompanyProfile(
  org: number,
  actor: number,
  role: string,
  id: number,
  revision: number,
  input: Record<string, unknown>,
): Promise<Result> {
  if (role === "viewer") return { ok: false, error: "Viewers cannot edit accounts." };
  const blocked = await billingWriteError(org);
  if (blocked) return { ok: false, error: blocked };
  const employees =
    input.employees === "" || input.employees === null || input.employees === undefined
      ? null
      : Number(input.employees);
  if (employees !== null && (!Number.isInteger(employees) || employees < 0 || employees > 10_000_000))
    return { ok: false, error: "Employees must be a whole number." };
  const linkedin = cleanLinkedin(input.linkedinUrl);
  if (linkedin === undefined) return { ok: false, error: "Use a linkedin.com link." };
  const city = cleanText(input.city, 100);
  const country = cleanText(input.country, 100);
  if (city === undefined || country === undefined)
    return { ok: false, error: "City and country are limited to 100 characters." };
  const revenue = revenueToMinor(input.annualRevenue);
  if (revenue === undefined)
    return { ok: false, error: "Annual revenue must be an amount like 250000 or 250000.50." };
  const ideal = input.idealCustomer === true;
  return withOrg(
    org,
    async (tx) => {
      const r = await tx.query<{ revision: number }>(
        `UPDATE companies
            SET employees = $3, linkedin_url = $4, city = $5, country = $6,
                annual_revenue_minor = $7::bigint, ideal_customer = $8, updated_at = now()
          WHERE id = $1 AND revision = $2 AND deleted_at IS NULL
          RETURNING revision`,
        [id, revision, employees, linkedin, city, country, revenue, ideal],
      );
      return r.rows[0]
        ? { ok: true as const, revision: r.rows[0].revision }
        : { ok: false as const, error: "This account changed or was archived. Reload and try again." };
    },
    actor,
  );
}

export async function contactProfile(org: number, id: number): Promise<ContactProfile | null> {
  return withOrg(org, async (tx) => {
    const row = (
      await tx.query<{ linkedin_url: string | null; city: string | null; revision: number }>(
        "SELECT linkedin_url, city, revision FROM contacts WHERE id = $1 AND deleted_at IS NULL",
        [id],
      )
    ).rows[0];
    return row ? { linkedinUrl: row.linkedin_url, city: row.city, revision: row.revision } : null;
  });
}

export async function saveContactProfile(
  org: number,
  actor: number,
  role: string,
  id: number,
  revision: number,
  input: Record<string, unknown>,
): Promise<Result> {
  if (role === "viewer") return { ok: false, error: "Viewers cannot edit contacts." };
  const blocked = await billingWriteError(org);
  if (blocked) return { ok: false, error: blocked };
  const linkedin = cleanLinkedin(input.linkedinUrl);
  if (linkedin === undefined) return { ok: false, error: "Use a linkedin.com link." };
  const city = cleanText(input.city, 100);
  if (city === undefined) return { ok: false, error: "City is limited to 100 characters." };
  return withOrg(
    org,
    async (tx) => {
      const r = await tx.query<{ revision: number }>(
        `UPDATE contacts SET linkedin_url = $3, city = $4, updated_at = now()
          WHERE id = $1 AND revision = $2 AND deleted_at IS NULL RETURNING revision`,
        [id, revision, linkedin, city],
      );
      return r.rows[0]
        ? { ok: true as const, revision: r.rows[0].revision }
        : { ok: false as const, error: "This contact changed or was archived. Reload and try again." };
    },
    actor,
  );
}
