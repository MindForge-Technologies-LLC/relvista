import { describe, expect, it } from "vitest";
import { planBackup } from "@/scripts/backup-branches.mjs";

/**
 * The daily backup job, decided from a branch list.
 *
 * It deletes things in a production database project, on a timer, with
 * nobody watching. So what is pinned here is mostly what it must never do:
 * prune without today's backup, delete a branch it did not make, or make room
 * for itself by removing somebody else's.
 */

type Branch = {
  id: string;
  name: string;
  parent_id?: string;
  default?: boolean;
  protected?: boolean;
};

const MAIN = "br-main";
const main: Branch = { id: MAIN, name: "main", default: true };
const auto = (day: string): Branch => ({
  id: `br-${day}`,
  name: `auto-${day}`,
  parent_id: MAIN,
});
const week = ["07", "08", "09", "10", "11", "12", "13"].map((d) =>
  auto(`2026-11-${d}`),
);
const plan = (branches: Branch[], over: Partial<{ keep: number; limit: number; today: string }> = {}) =>
  planBackup({ branches, parentId: MAIN, today: "2026-11-14", keep: 7, limit: 10, ...over });

describe("taking today's backup", () => {
  it("creates it when it is not there", () => {
    const result = plan([main]);
    expect(result.problems).toEqual([]);
    expect(result.create).toBe("auto-2026-11-14");
    expect(result.remove).toEqual([]);
  });

  it("does nothing the second time it runs that day", () => {
    const result = plan([main, auto("2026-11-14")]);
    expect(result.create).toBeNull();
    expect(result.remove).toEqual([]);
    expect(result.problems).toEqual([]);
  });

  it("refuses a production branch that is not in the project", () => {
    const result = planBackup({ branches: [main], parentId: "br-typo", today: "2026-11-14", keep: 7, limit: 10 });
    expect(result.problems[0]).toMatch(/not in this project/);
    expect(result.remove).toEqual([]);
  });
});

describe("pruning", () => {
  it("keeps seven days including today and removes only the oldest", () => {
    const result = plan([main, ...week]);
    expect(result.create).toBe("auto-2026-11-14");
    expect(result.remove.map((b: Branch) => b.name)).toEqual(["auto-2026-11-07"]);
    expect(result.kept).toHaveLength(7);
    expect(result.kept[0]).toBe("auto-2026-11-14");
  });

  it("catches up after days when it did not run", () => {
    const stale = ["01", "02", "03", "04", "05", "06", "07", "08", "09"].map((d) => auto(`2026-11-${d}`));
    // Ten branches already: at the limit, so nothing may be created — and
    // therefore nothing may be pruned either.
    const blocked = plan([main, ...stale]);
    expect(blocked.problems).toHaveLength(1);
    expect(blocked.remove).toEqual([]);
  });

  it("orders by the date in the name, not by the order the API returned", () => {
    const result = plan([...week].reverse().concat(main), { keep: 3 });
    expect(result.kept).toEqual(["auto-2026-11-14", "auto-2026-11-13", "auto-2026-11-12"]);
    expect(result.remove.map((b: Branch) => b.name).sort()).toEqual([
      "auto-2026-11-07", "auto-2026-11-08", "auto-2026-11-09", "auto-2026-11-10", "auto-2026-11-11",
    ]);
  });

  it("never lists today's branch for removal", () => {
    const result = plan([main, auto("2026-11-14"), ...week], { keep: 1 });
    expect(result.remove.map((b: Branch) => b.name)).not.toContain("auto-2026-11-14");
    expect(result.kept).toEqual(["auto-2026-11-14"]);
  });
});

describe("what it will not delete", () => {
  const old = Array.from({ length: 3 }, (_, i) => `2026-10-0${i + 1}`);

  it("leaves a branch somebody made by hand, however old", () => {
    const manual: Branch = { id: "br-manual", name: "backup-2026-11-14-before-0053", parent_id: MAIN };
    const result = plan([main, manual, ...week]);
    expect(result.remove.map((b: Branch) => b.id)).not.toContain("br-manual");
  });

  it("leaves anything whose name only starts like one of its own", () => {
    const lookalikes: Branch[] = [
      { id: "a", name: "auto-2026-10-01-keep", parent_id: MAIN },
      { id: "b", name: "auto-restore-drill", parent_id: MAIN },
      { id: "c", name: "auto-20261001", parent_id: MAIN },
    ];
    const result = plan([main, ...lookalikes], { keep: 1 });
    expect(result.remove).toEqual([]);
  });

  it("leaves a correctly named branch that hangs off a different parent", () => {
    const elsewhere = old.map((day) => ({ ...auto(day), parent_id: "br-staging" }));
    expect(plan([main, ...elsewhere], { keep: 1 }).remove).toEqual([]);
  });

  it("leaves a default or protected branch even with one of its names", () => {
    const guarded: Branch[] = [
      { ...auto("2026-10-01"), protected: true },
      { ...auto("2026-10-02"), default: true },
    ];
    expect(plan([main, ...guarded], { keep: 1 }).remove).toEqual([]);
  });
});

describe("the branch limit", () => {
  it("fails rather than deleting to make room, and names what is in the way", () => {
    const others = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `preview-${i}`, parent_id: MAIN }));
    const result = plan([main, ...others]);
    expect(result.problems[0]).toMatch(/10 of 10 branches/);
    expect(result.problems[0]).toMatch(/preview-0/);
    expect(result.remove).toEqual([]);
  });

  it("is not a problem when today's backup already exists", () => {
    const others = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `preview-${i}`, parent_id: MAIN }));
    const result = plan([main, auto("2026-11-14"), ...others]);
    expect(result.problems).toEqual([]);
  });
});
