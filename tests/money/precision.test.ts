import { describe, it, expect } from "vitest";
import {
  minorToDecimal,
  minorToDisplay,
  parseMoney,
  moneyInput,
} from "@/lib/money";
import { monthlyMinor } from "@/lib/pricing";
describe("exact decimal inputs", () => {
  it("preserves cents and rejects malformed amounts", () => {
    for (const [value, minor] of [
      ["100.25", 10025],
      ["0.01", 1],
      ["1000000000", 100000000000],
      ["0", 0],
    ] as const) {
      expect(parseMoney(value)).toBe(minor);
      expect(parseMoney(moneyInput(minor))).toBe(minor);
    }
    for (const value of [
      "",
      null,
      100.25,
      "1e3",
      "-1",
      "1.001",
      "Infinity",
      "1000000000.01",
    ])
      expect(parseMoney(value)).toBeNull();
  });
  it("writes minor units as an exact decimal without ever dividing", () => {
    for (const [minor, text] of [
      ["10025", "100.25"],
      ["1", "0.01"],
      ["0", "0.00"],
      ["100", "1.00"],
      ["-250", "-2.50"],
      // Past Number.MAX_SAFE_INTEGER: a workspace-wide total can get here,
      // and this is the case a divide-by-100 would quietly get wrong.
      ["900719925474099312", "9007199254740993.12"],
    ] as const)
      expect(minorToDecimal(minor)).toBe(text);
    for (const bad of ["", "1.5", "abc", "1e3"])
      expect(() => minorToDecimal(bad)).toThrow();
  });
  it("groups thousands for reading without touching the amount", () => {
    for (const [minor, text] of [
      ["1200000", "12,000.00"],
      ["99", "0.99"],
      ["100000", "1,000.00"],
      ["-123456789", "-1,234,567.89"],
      ["900719925474099312", "9,007,199,254,740,993.12"],
    ] as const)
      expect(minorToDisplay(minor)).toBe(text);
  });
  it("charges per editor on paid plans and nothing on Free", () => {
    expect([1, 2, 3, 4, 10].map((n) => monthlyMinor("standard", n))).toEqual([1500, 3000, 4500, 6000, 15000]);
    expect([1, 3, 10].map((n) => monthlyMinor("premium", n))).toEqual([2900, 8700, 29000]);
    expect(monthlyMinor("free", 3)).toBe(0);
  });
});
