import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyReleaseSchema } from "@/lib/release-health";
import { migrationManifest } from "@/scripts/lib/release-build.mjs";

/**
 * The build's migrations must be the first rows of the ledger.
 *
 * Until 14 November 2026 they had to be *all* of it, and that made the
 * documented release order an outage: the moment a migration was recorded, the
 * live build — which checks this on the lookup that starts every signed-in
 * request — stopped serving, until the build that expected the new row was
 * deployed.
 *
 * So the property worth pinning is the asymmetry. A database that is behind
 * the build is the incident this check exists for, and stays refused. A
 * database that is ahead by later migrations is the first half of a release,
 * and serves. Everything else is still a mismatch, including the case that
 * looks most like "ahead" and is not: a row slipped in between two the build
 * knows.
 */

type Row = { filename: string; sha256: string };

// The build side hashes exactly this: the sorted list, as JSON.
const digestOf = (rows: Row[]) =>
  createHash("sha256").update(JSON.stringify(rows)).digest("hex");

const shipped: Row[] = [
  { filename: "0001_init.sql", sha256: "aa" },
  { filename: "0002_tenancy.sql", sha256: "bb" },
  { filename: "0003_deals.sql", sha256: "cc" },
];
const expected = digestOf(shipped);

describe("a database that matches the build", () => {
  it("is current", () => {
    expect(verifyReleaseSchema(shipped, expected)).toBe("current");
  });

  it("is current whatever order the ledger came back in", () => {
    // `app_release_manifest()` promises no order; the check must not need one.
    expect(verifyReleaseSchema([...shipped].reverse(), expected)).toBe(
      "current",
    );
  });

  it("ignores columns the ledger has and the digest does not", () => {
    const withTimestamps = shipped.map((row) => ({
      ...row,
      applied_at: "2026-11-14T00:00:00Z",
    }));
    expect(verifyReleaseSchema(withTimestamps, expected)).toBe("current");
  });
});

describe("a database that is ahead of the build", () => {
  it("serves when one later migration has been applied", () => {
    expect(
      verifyReleaseSchema(
        [...shipped, { filename: "0004_renewals.sql", sha256: "dd" }],
        expected,
      ),
    ).toBe("ahead");
  });

  it("serves when several have, in any order", () => {
    expect(
      verifyReleaseSchema(
        [
          { filename: "0005_sample_data.sql", sha256: "ee" },
          ...shipped,
          { filename: "0004_renewals.sql", sha256: "dd" },
        ],
        expected,
      ),
    ).toBe("ahead");
  });
});

describe("everything else is still a mismatch", () => {
  it("refuses a database that is behind the build", () => {
    // Code deployed before its SQL: the three outages this check was built on.
    expect(() => verifyReleaseSchema(shipped.slice(0, 2), expected)).toThrow(
      "Release schema mismatch",
    );
    expect(() => verifyReleaseSchema([], expected)).toThrow(
      "Release schema mismatch",
    );
  });

  it("refuses a migration the build knows with a different checksum", () => {
    const edited = [shipped[0]!, { ...shipped[1]!, sha256: "changed" }, shipped[2]!];
    expect(() => verifyReleaseSchema(edited, expected)).toThrow(
      "Release schema mismatch",
    );
  });

  it("refuses a changed checksum even when later migrations follow it", () => {
    // "Ahead" must not become a way to stop looking at the rows that matter.
    const edited = [
      { ...shipped[0]!, sha256: "changed" },
      shipped[1]!,
      shipped[2]!,
      { filename: "0004_renewals.sql", sha256: "dd" },
    ];
    expect(() => verifyReleaseSchema(edited, expected)).toThrow(
      "Release schema mismatch",
    );
  });

  it("refuses an extra migration that sorts before the last one the build knows", () => {
    // Applied in filename order, this database passed through a state the
    // build was never tested against. A superset is not a prefix.
    const interleaved = [
      ...shipped,
      { filename: "0002b_hotfix.sql", sha256: "zz" },
    ];
    expect(() => verifyReleaseSchema(interleaved, expected)).toThrow(
      "Release schema mismatch",
    );
  });

  it("refuses a database missing a middle migration, however many follow", () => {
    const gap = [
      shipped[0]!,
      shipped[2]!,
      { filename: "0004_renewals.sql", sha256: "dd" },
    ];
    expect(() => verifyReleaseSchema(gap, expected)).toThrow(
      "Release schema mismatch",
    );
  });

  it("refuses a build that shipped no migrations at all", () => {
    // Its list is the empty prefix of every ledger. If that counted, a build
    // made from the wrong directory would be "ahead" of any database.
    const nothing = digestOf([]);
    expect(() => verifyReleaseSchema(shipped, nothing)).toThrow(
      "Release schema mismatch",
    );
    expect(() => verifyReleaseSchema([], nothing)).toThrow(
      "Release schema mismatch",
    );
  });

  it("refuses an expected value that is not a digest", () => {
    // An unset or mangled build variable must not be satisfiable by anything —
    // least of all by the empty prefix of whatever the ledger holds.
    for (const bad of ["", "development", expected.slice(0, 63), expected + "0", expected.toUpperCase()])
      expect(() => verifyReleaseSchema(shipped, bad)).toThrow(
        "Release schema mismatch",
      );
  });
});

describe("against this repository's real migrations", () => {
  // The same function the build uses to produce CRM_SCHEMA_DIGEST, so this
  // fails if the two sides ever stop hashing the same thing in the same order.
  const real = migrationManifest() as Row[];
  const realDigest = digestOf(real);

  it("is current for the checkout's own ledger", () => {
    expect(real.length).toBeGreaterThan(50);
    expect(verifyReleaseSchema(real, realDigest)).toBe("current");
  });

  it("keeps a build made one migration ago serving", () => {
    // The release this was written for: a build that shipped without the
    // newest migration, meeting a database that has it.
    const previousBuild = digestOf(real.slice(0, -1));
    expect(verifyReleaseSchema(real, previousBuild)).toBe("ahead");
  });

  it("stops a build that expects a migration the database lacks", () => {
    expect(() => verifyReleaseSchema(real.slice(0, -1), realDigest)).toThrow(
      "Release schema mismatch",
    );
  });
});
