import { describe, expect, it } from "vitest";
import {
  ALL_OWNERS,
  ANY_ACTIVITY,
  ANY_STAGE,
  DEFAULT_FILTERS,
  companiesHref,
  filtersToQuery,
  parseFilters,
  type CompanyFilters,
} from "@/lib/companies";

/**
 * The filters, as they travel through the URL.
 *
 * Two properties matter here and neither is obvious from reading the code.
 *
 * The first is that the default view has exactly one address. If
 * `filtersToQuery` emitted every value, `/companies` and
 * `/companies?sort=pipelineValue&owner=all&stage=any&activity=0` would be
 * two URLs for one screen, and the toolbar would start writing query strings
 * the moment anything was touched and never stop.
 *
 * The second is that a hand-typed, truncated or stale link cannot put the
 * table into a state the toolbar is not showing. `parseFilters` is the only
 * way values enter the page, so anything it waves through is something the
 * menus have to be able to display.
 */

describe("parseFilters", () => {
  it("reads nothing as the defaults", () => {
    expect(parseFilters({})).toEqual(DEFAULT_FILTERS);
  });

  it("reads a full set", () => {
    expect(
      parseFilters({
        sort: "name",
        owner: "7",
        stage: "Discovery",
        activity: "30",
      }),
    ).toEqual({
      sortBy: "name",
      owner: "7",
      stage: "Discovery",
      activityWindow: 30,
    });
  });

  it("keeps unassigned, which is not an id", () => {
    expect(parseFilters({ owner: "unassigned" }).owner).toBe("unassigned");
  });

  it("falls back on a sort key that is not one", () => {
    // `sortBy` is the one value that reaches ORDER BY as text. It gets there
    // only through a lookup table, and only after this.
    expect(parseFilters({ sort: "name; DROP TABLE companies" }).sortBy).toBe(
      DEFAULT_FILTERS.sortBy,
    );
    expect(parseFilters({ sort: "" }).sortBy).toBe(DEFAULT_FILTERS.sortBy);
  });

  it("falls back on an owner that is not an id", () => {
    // A display name is the specific wrong value worth naming: the profile
    // panel used to put one here, and it matched no row.
    for (const owner of ["Sam Lee", "3.5", "1e3", " 3", "-1", ""]) {
      expect(parseFilters({ owner }).owner).toBe(ALL_OWNERS);
    }
  });

  it("falls back on a window nobody can choose from the menu", () => {
    // 45 is a perfectly good number of days and not one of the four options,
    // so a toolbar showing "Any time" over a 45-day filter is the thing this
    // prevents.
    for (const activity of ["45", "0", "-30", "abc", ""]) {
      expect(parseFilters({ activity }).activityWindow).toBe(ANY_ACTIVITY);
    }
    expect(parseFilters({ activity: "90" }).activityWindow).toBe(90);
  });

  it("accepts a stage name it has never heard of", () => {
    /*
     * Deliberately open: segments are a closed set but stages are rows, so
     * there is no list to check against. An unknown name matches no company,
     * which is the right answer for a stage that has been renamed since the
     * link was sent.
     */
    expect(parseFilters({ stage: "Bespoke Stage" }).stage).toBe("Bespoke Stage");
    expect(parseFilters({ stage: "x".repeat(101) }).stage).toBe(ANY_STAGE);
    expect(parseFilters({ stage: "" }).stage).toBe(ANY_STAGE);
  });

  it("takes the first of a repeated key", () => {
    expect(parseFilters({ owner: ["7", "9"] }).owner).toBe("7");
  });
});

describe("filtersToQuery", () => {
  it("writes nothing when nothing is set", () => {
    expect(filtersToQuery(DEFAULT_FILTERS)).toBe("");
    expect(companiesHref(DEFAULT_FILTERS)).toBe("/companies");
  });

  it("writes only what differs from the default", () => {
    expect(
      companiesHref({ ...DEFAULT_FILTERS, owner: "7" }),
    ).toBe("/companies?owner=7");
  });

  it("round-trips every filter", () => {
    const filters: CompanyFilters = {
      sortBy: "winProbability",
      owner: "unassigned",
      stage: "Land & Expand",
      activityWindow: 7,
    };

    // The ampersand in the stage name is the case a hand-built query string
    // gets wrong; URLSearchParams encodes it.
    expect(parseFilters(Object.fromEntries(new URLSearchParams(filtersToQuery(filters))))).toEqual(
      filters,
    );
  });
});
