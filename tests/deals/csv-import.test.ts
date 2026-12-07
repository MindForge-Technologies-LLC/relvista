import { describe, expect, it } from "vitest";
import {
  dealImportMoney,
  importableDeals,
  readDealImport,
  type DealImportContext,
} from "@/lib/import-deals";

const context: DealImportContext = {
  companies: [{ id: 1, name: "Acme" }],
  pipelines: [
    { id: 10, name: "Sales" },
    { id: 20, name: "Renewals" },
  ],
  stages: [
    {
      id: 11,
      pipelineId: 10,
      name: "Qualified",
      probability: 25,
      outcome: "open",
    },
    { id: 12, pipelineId: 10, name: "Won", probability: 100, outcome: "won" },
    {
      id: 21,
      pipelineId: 20,
      name: "Qualified",
      probability: 70,
      outcome: "open",
    },
  ],
  members: [{ id: 5, name: "Dana", email: "dana@example.test" }],
  existing: [],
};
const read = (csv: string, data = context) => readDealImport(csv, data, 10);
const base = "Name,Company,Stage,Value";

describe("deal CSV parsing", () => {
  it("matches aliases, BOM and quoted fields, and inherits stage probability", () => {
    const reading = read(
      '\uFEFFOpportunity,Account,Deal stage,Amount,Owner email\r\n"Expansion, phase 2", acme ,qualified,"$1,250.50",DANA@example.test',
    );
    expect(reading.fatal).toBeNull();
    expect(reading.rows[0]).toMatchObject({
      name: "Expansion, phase 2",
      companyId: 1,
      pipelineId: 10,
      stageId: 11,
      ownerId: 5,
      valueMinor: 125050,
      probability: 25,
      problems: [],
    });
  });
  it("resolves stage names within the named pipeline", () => {
    expect(
      read(`${base},Pipeline\nRenewal,Acme,Qualified,10,Renewals`).rows[0],
    ).toMatchObject({
      pipelineId: 20,
      stageId: 21,
      probability: 70,
      problems: [],
    });
  });
  it.each(["0", "0.01", "0.29", "123.45", "1,000,000,000.00"])(
    "parses exact minor units: %s",
    (value) => {
      const expected: Record<string, number> = {
        "0": 0,
        "0.01": 1,
        "0.29": 29,
        "123.45": 12345,
        "1,000,000,000.00": 100000000000,
      };
      expect(dealImportMoney(value)).toBe(expected[value]);
    },
  );
  it.each([
    "",
    "-1",
    "1.001",
    "1e3",
    "12,34",
    "1.000,50",
    "EUR 12",
    "NaN",
    "1000000000.01",
  ])("rejects invalid amounts: %s", (value) => {
    expect(dealImportMoney(value)).toBeNull();
  });
  it("rejects missing columns, oversized files and malformed quoting", () => {
    expect(read("name\nDeal").fatal).toContain("Missing company");
    expect(
      read(`${base}\n${Array(501).fill("Deal,Acme,Qualified,1").join("\n")}`)
        .fatal,
    ).toContain("500");
    expect(read(`${base}\n"Deal,Acme,Qualified,1`).fatal).toContain("quoting");
    expect(read(`${base}\n"Deal"oops,Acme,Qualified,1`).fatal).toContain(
      "quoting",
    );
  });
  it("refuses missing and ambiguous references without guessing", () => {
    const row = read(
      `${base},Pipeline,Owner\nDeal,Unknown,Qualified,1,Missing,Stranger`,
    ).rows[0];
    expect(row.problems.join(" ")).toMatch(
      /Company not found.*Pipeline not found.*Owner not found/,
    );
    const ambiguous = read(`${base}\nDeal,Acme,Qualified,1`, {
      ...context,
      companies: [...context.companies, { id: 2, name: "ACME" }],
    });
    expect(ambiguous.rows[0].problems.join(" ")).toContain("ambiguous");
    expect(importableDeals(ambiguous, true)).toEqual([]);
  });
  it("requires real dates and explicit historical closure for won/lost deals", () => {
    expect(
      read(`${base},Expected close\nDeal,Acme,Qualified,1,2026-02-31`).rows[0]
        .problems,
    ).toHaveLength(1);
    expect(read(`${base}\nDeal,Acme,Won,1`).rows[0].problems.join()).toContain(
      "actual closed date",
    );
    expect(
      read(`${base},Closed date\nDeal,Acme,Won,1,2024-02-29`).rows[0],
    ).toMatchObject({ closedDate: "2024-02-29", problems: [] });
    expect(
      read(
        `${base},Closed date\nDeal,Acme,Qualified,1,2024-02-29`,
      ).rows[0].problems.join(),
    ).toContain("Open deals");
  });
  it("rejects non-USD, fractional probability, extra cells and null characters", () => {
    const row = read(
      `${base},Currency,Probability\nD\0eal,Acme,Qualified,1,EUR,1.5,extra`,
    ).rows[0];
    expect(row.problems).toHaveLength(4);
    expect(read(`${base},Probability\nDeal,Acme,Qualified,1,%`).rows[0].problems.join()).toContain("Probability");
  });
  it("skips duplicates by account and pipeline, only reserving valid rows", () => {
    const reading = read(
      `${base}\nDeal,Acme,Qualified,bad\nDeal,Acme,Qualified,1\n deal ,Acme,Qualified,2`,
    );
    expect(reading.rows.map((row) => row.duplicate)).toEqual([
      false,
      false,
      true,
    ]);
    expect(importableDeals(reading, true)).toHaveLength(1);
    expect(importableDeals(reading, false)).toHaveLength(2);
    const existing = read(
      `${base},Pipeline\nDeal,Acme,Qualified,1,Sales\nDeal,Acme,Qualified,1,Renewals`,
      {
        ...context,
        existing: [{ name: "Deal", companyId: 1, pipelineId: 10 }],
      },
    );
    expect(existing.rows.map((row) => row.duplicate)).toEqual([true, false]);
  });
});
