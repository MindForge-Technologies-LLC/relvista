import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll, type Sql } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  companyScoreHistory,
  companyScores,
  saveCompanyScores,
} from "@/lib/db/scores";

/**
 * Account scoring.
 *
 * The table is append-only, so the two things worth proving are that the
 * newest row is the one that counts and that pressing Save without changing
 * anything does not write — a panel that saves all three cards together
 * would otherwise grow three rows and three new reviewers every time
 * somebody opened it.
 */

let acme: number;
let acmeRep: number;
let other: number;
let otherRep: number;

async function company(tx: Sql, orgId: number, name: string) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${orgId}, ${name}) RETURNING id`;
  return Number(row!.id);
}

/** Straight from the table, bypassing DISTINCT ON, to count the history. */
async function history(companyId: number, kind: string) {
  return migrator<{ stars: number; verdict: string | null }[]>`
    SELECT stars, verdict FROM company_scores
     WHERE company_id = ${companyId} AND kind = ${kind}
     ORDER BY created_at, id`;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  acmeRep = Number(a!.user_id);

  const [b] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);
  otherRep = Number(b!.user_id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("company scores", () => {
  it("reads back a saved score with the person who made it", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));

    const saved = await saveCompanyScores(acme, acmeRep, id, [
      { kind: "business", stars: 4, verdict: "Right shape, wrong year" },
    ]);

    expect(saved).toHaveLength(1);
    expect(saved![0]).toMatchObject({
      kind: "business",
      stars: 4,
      verdict: "Right shape, wrong year",
      reviewerName: "Acme Rep",
    });
    expect(saved![0]!.scoredAt).toBeInstanceOf(Date);
  });

  it("has no row for a card nobody has scored", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Dormant"));

    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "technical", stars: 2, verdict: null },
    ]);

    const scores = await companyScores(acme, id);
    // Absence, not a zero: the panel shows "Not scored yet" rather than a
    // rating nobody gave.
    expect(scores.map((s) => s.kind)).toEqual(["technical"]);
  });

  it("writes nothing when nothing changed", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Contoso"));
    const once = [{ kind: "business" as const, stars: 3, verdict: "Maybe" }];

    await saveCompanyScores(acme, acmeRep, id, once);
    await saveCompanyScores(acme, acmeRep, id, once);
    await saveCompanyScores(acme, acmeRep, id, once);

    // One row, so the reviewer and the timestamp still belong to the person
    // who actually made the call rather than the last one to press Save.
    expect(await history(id, "business")).toHaveLength(1);
  });

  it("treats a changed verdict as a new judgement, and keeps the old one", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Globex"));

    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "technical", stars: 4, verdict: "Clean stack" },
    ]);
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "technical", stars: 2, verdict: "Clean stack" },
    ]);

    const rows = await history(id, "technical");
    expect(rows.map((r) => r.stars)).toEqual([4, 2]);

    // The current score is the newest; the four is still on the record.
    const current = await companyScores(acme, id);
    expect(current).toHaveLength(1);
    expect(current[0]!.stars).toBe(2);
  });

  it("notices a verdict changing on its own", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Initech"));

    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "commercial", stars: 5, verdict: null },
    ]);
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "commercial", stars: 5, verdict: "Budget confirmed" },
    ]);

    // NULL and a string are different, which `=` would have called neither.
    expect(await history(id, "commercial")).toHaveLength(2);
    expect((await companyScores(acme, id))[0]!.verdict).toBe("Budget confirmed");
  });

  it("refuses a rating outside one to five", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Umbrella"));

    await expect(
      saveCompanyScores(acme, acmeRep, id, [
        { kind: "business", stars: 9, verdict: null },
      ]),
    ).rejects.toThrow(/company_scores_stars_range/);
  });

  it("refuses an unknown card", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Stark"));

    await expect(
      saveCompanyScores(acme, acmeRep, id, [
        // @ts-expect-error — the point is the column, not the type.
        { kind: "vibes", stars: 5, verdict: null },
      ]),
    ).rejects.toThrow(/company_scores_kind_known/);
  });

  it("will not score another organisation's account", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Not Yours"));

    /*
     * The policy alone would allow this: the row would carry Acme's org_id,
     * which satisfies WITH CHECK, and the foreign key to companies does not
     * consult a policy. So the company is looked up under this scope first.
     */
    const saved = await saveCompanyScores(acme, acmeRep, theirs, [
      { kind: "business", stars: 1, verdict: "Theirs" },
    ]);

    expect(saved).toBeNull();
    expect(await history(theirs, "business")).toHaveLength(0);
  });

  it("keeps one tenant's scores out of another's", async () => {
    const mine = await asOrg(acme, (tx) => company(tx, acme, "Mine"));
    const theirs = await asOrg(other, (tx) => company(tx, other, "Theirs"));

    await saveCompanyScores(acme, acmeRep, mine, [
      { kind: "business", stars: 5, verdict: "Ours" },
    ]);
    await saveCompanyScores(other, otherRep, theirs, [
      { kind: "business", stars: 1, verdict: "Theirs" },
    ]);

    expect((await companyScores(acme, mine))[0]!.verdict).toBe("Ours");
    // Their company's id read under our scope: nothing, not their verdict.
    expect(await companyScores(acme, theirs)).toEqual([]);
  });
});

describe("companyScoreHistory", () => {
  it("is empty until a score has been superseded", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "business", stars: 4, verdict: "Strong fit" },
    ]);

    // One score is the current score, not a history of one.
    expect(await companyScoreHistory(acme, id)).toEqual([]);
  });

  it("returns what the score used to be, newest first", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "technical", stars: 4, verdict: "Clean stack" },
    ]);
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "technical", stars: 2, verdict: "Stalled on SSO" },
    ]);
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "technical", stars: 1, verdict: "No integration path" },
    ]);

    const earlier = await companyScoreHistory(acme, id);

    // The current score (1) is excluded; the two it replaced come back
    // newest first, which is the order the panel reads them in.
    expect(earlier.map((s) => s.stars)).toEqual([2, 4]);
    expect(earlier[0]!.verdict).toBe("Stalled on SSO");
  });

  it("never includes the row the card is showing", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "business", stars: 5, verdict: "First" },
      { kind: "commercial", stars: 3, verdict: "Budget unclear" },
    ]);
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "business", stars: 2, verdict: "Second" },
    ]);

    const current = await companyScores(acme, id);
    const earlier = await companyScoreHistory(acme, id);

    // Both reads rank on the same ordering, so no row can be in both.
    const currentKeys = new Set(
      current.map((s) => `${s.kind}:${s.scoredAt.toISOString()}`),
    );
    for (const previous of earlier) {
      expect(
        currentKeys.has(`${previous.kind}:${previous.scoredAt.toISOString()}`),
      ).toBe(false);
    }
    expect(earlier.map((s) => s.verdict)).toEqual(["First"]);
  });

  it("keeps each kind's history separate", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwind"));
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "business", stars: 5, verdict: "b1" },
      { kind: "technical", stars: 5, verdict: "t1" },
    ]);
    await saveCompanyScores(acme, acmeRep, id, [
      { kind: "business", stars: 1, verdict: "b2" },
      { kind: "technical", stars: 1, verdict: "t2" },
    ]);

    const earlier = await companyScoreHistory(acme, id);

    expect(earlier.filter((s) => s.kind === "business").map((s) => s.verdict)).toEqual(["b1"]);
    expect(earlier.filter((s) => s.kind === "technical").map((s) => s.verdict)).toEqual(["t1"]);
  });

  it("cannot read another tenant's history", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));
    await saveCompanyScores(other, otherRep, theirs, [
      { kind: "business", stars: 5, verdict: "one" },
    ]);
    await saveCompanyScores(other, otherRep, theirs, [
      { kind: "business", stars: 1, verdict: "two" },
    ]);

    expect(await companyScoreHistory(acme, theirs)).toEqual([]);
  });
});
