import { expect, it } from "vitest";
import { manifestProblems } from "@/lib/release-manifest";
import { validSprint, workFilters } from "@/lib/work";
import { day } from "@/lib/validation";
it("fails closed on pending, changed and unknown migrations", () => {
  const local = [
    { filename: "0001.sql", sha256: "a" },
    { filename: "0002.sql", sha256: "b" },
  ];
  expect(manifestProblems(local, local)).toEqual([]);
  expect(
    manifestProblems(local, [
      { filename: "0001.sql", sha256: "wrong" },
      { filename: "0003.sql", sha256: "c" },
    ]),
  ).toEqual([
    "Changed migration: 0001.sql",
    "Pending migration: 0002.sql",
    "Database ahead of checkout: 0003.sql",
  ]);
});
it("validates calendar dates and bounds untrusted work filters", () => {
  expect(day("2026-02-29")).toBe(false);
  expect(day("2028-02-29")).toBe(true);
  expect(day("0000-01-01")).toBe(false);
  expect(
    validSprint({
      teamId: 1,
      name: "Sprint",
      goal: "",
      startsOn: "2026-11-20",
      endsOn: "2026-11-10",
    }),
  ).toBe(false);
  expect(
    workFilters({ team: "NaN", assignee: "me", sprint: "backlog" }, 7),
  ).toMatchObject({ team: null, assignee: 7, sprint: 0 });
});
