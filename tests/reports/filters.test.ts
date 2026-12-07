import { describe, expect, it } from "vitest";
import {
  DEFAULT_REPORT_FILTERS as base,
  parseReportFilters,
} from "@/lib/report-filters";

describe("saved report filter contract", () => {
  it("accepts defaults and exact inclusive date ranges", () => {
    expect(parseReportFilters(base)).toEqual(base);
    const range = {
      ...base,
      pipelineId: 1,
      owner: 2,
      outcome: "won",
      close: "range",
      from: "2024-02-29",
      to: "2024-02-29",
      currency: "USD",
    };
    expect(parseReportFilters(range)).toEqual(range);
    expect(parseReportFilters({ ...range, from: null })).not.toBeNull();
    expect(parseReportFilters({ ...range, to: null })).not.toBeNull();
  });
  it.each([
    null,
    [],
    {},
    { ...base, sql: "DROP TABLE deals" },
    { ...base, pipelineId: "1" },
    { ...base, pipelineId: -1 },
    { ...base, owner: 1.5 },
    { ...base, owner: "someone" },
    { ...base, outcome: ["open"] },
    { ...base, outcome: "unknown" },
    { ...base, currency: "usd" },
    { ...base, currency: "USD OR 1=1" },
    { ...base, close: "range" },
    { ...base, close: "range", from: "2026-02-30" },
    { ...base, close: "range", from: "0000-01-01" },
    { ...base, close: "range", from: "2026-03-01", to: "2026-02-01" },
    { ...base, close: "missing", from: "2026-01-01" },
  ])("rejects malformed or unsupported filter definitions (%#)", (input) => {
    expect(parseReportFilters(input)).toBeNull();
  });
});
