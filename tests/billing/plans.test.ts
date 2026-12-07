import { describe, expect, it } from "vitest";
import {
  COMPARISON_SECTIONS,
  FEATURE_PLAN,
  PLAN_ORDER,
  editorLimit,
  monthlyMinor,
  planIncludes,
  type Feature,
} from "@/lib/pricing";
import { planFor } from "@/lib/db/billing";

describe("the plans", () => {
  it("lists every gated feature in the comparison table, once", () => {
    const shown = COMPARISON_SECTIONS.flatMap((s) => s.rows).map((r) => r.feature).filter(Boolean) as Feature[];
    expect(new Set(shown)).toEqual(new Set(Object.keys(FEATURE_PLAN)));
    expect(shown.length).toBe(new Set(shown).size);
  });

  it("only adds features going up", () => {
    for (const feature of Object.keys(FEATURE_PLAN) as Feature[]) {
      const marks = PLAN_ORDER.map((p) => planIncludes(p, feature));
      expect(marks).toEqual([...marks].sort((a, b) => Number(a) - Number(b)));
      expect(planIncludes("free", feature)).toBe(false);
      expect(planIncludes("premium", feature)).toBe(true);
    }
  });

  it("limits Free to three editors and prices paid plans per editor", () => {
    expect(editorLimit("free")).toBe(3);
    expect(editorLimit("standard")).toBeNull();
    expect(monthlyMinor("standard", 0)).toBe(1500);
    expect(monthlyMinor("premium", 4)).toBe(11600);
  });

  it("chooses the plan in force from the billing state", () => {
    expect(planFor("trialing", null)).toBe("premium");
    expect(planFor("active", "standard")).toBe("standard");
    expect(planFor("past-due", "premium")).toBe("premium");
    expect(planFor("active", null)).toBe("premium");
    expect(planFor("trial-expired", "premium")).toBe("free");
    expect(planFor("canceled", "standard")).toBe("free");
  });
});

describe("advertised prices", () => {
  // lib/seo.ts and llms.txt once typed "$15" and "$29" by hand; they must
  // quote lib/pricing.ts so a price change reaches every public surface.
  it("puts the charged prices in the /pricing metadata", async () => {
    const { PLAN_EDITOR_MINOR, TRIAL_DAYS, usd } = await import("@/lib/pricing");
    const { SITE_ROUTES } = await import("@/lib/seo");
    const pricing = SITE_ROUTES.find((r) => r.path === "/pricing");
    expect(pricing?.description).toContain(usd(PLAN_EDITOR_MINOR.standard));
    expect(pricing?.description).toContain(usd(PLAN_EDITOR_MINOR.premium));
    expect(pricing?.description).toContain(`${TRIAL_DAYS}-day`);
  });

  it("formats whole-dollar prices without cents", async () => {
    const { usd } = await import("@/lib/pricing");
    expect(usd(1500)).toBe("$15");
    expect(usd(1250)).toBe("$12.50");
  });
});
