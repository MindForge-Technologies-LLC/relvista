import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll, type Sql } from "./harness";
import { endPool } from "@/lib/db/client";
import { assignOwner } from "@/lib/db/companies";

/**
 * Reassigning the companies table's selection.
 *
 * The interesting cases are the ones a naive UPDATE gets wrong: a selection
 * that is already half-correct must report only what it changed, an id from
 * another organisation must change nothing at all, and the new owner must be
 * told once rather than once per account.
 */

let acme: number;
let rep: number;
let boss: number;
let other: number;
let otherRep: number;

async function company(tx: Sql, orgId: number, name: string, ownerId: number | null = null) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name, owner_id)
    VALUES (${orgId}, ${name}, ${ownerId}) RETURNING id`;
  return Number(row!.id);
}

async function ownerOf(companyId: number) {
  const [row] = await migrator<{ owner_id: string | null }[]>`
    SELECT owner_id FROM companies WHERE id = ${companyId}`;
  return row!.owner_id === null ? null : Number(row!.owner_id);
}

async function notifications() {
  return migrator<{ user_id: string | null; message: string }[]>`
    SELECT user_id, message FROM notifications ORDER BY id`;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);

  const [b] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Other', 'other', 'rep@other.test', 'Other Rep')`;
  other = Number(b!.org_id);
  otherRep = Number(b!.user_id);

  // `users` is global and the application may not write it directly, so a
  // second colleague is seeded as the migrator. See people.test.ts.
  const [second] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('boss@acme.test', 'Acme Boss') RETURNING id`;
  boss = Number(second!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${boss}, 'admin')`;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("assignOwner", () => {
  it("assigns the selection and reports how many changed", async () => {
    const ids = await asOrg(acme, async (tx) => [
      await company(tx, acme, "Northwind"),
      await company(tx, acme, "Contoso"),
    ]);

    expect(await assignOwner(acme, rep, ids, boss)).toBe(2);
    expect(await ownerOf(ids[0]!)).toBe(boss);
    expect(await ownerOf(ids[1]!)).toBe(boss);
  });

  it("counts only the rows that were not already theirs", async () => {
    const ids = await asOrg(acme, async (tx) => [
      await company(tx, acme, "Already", boss),
      await company(tx, acme, "Not yet"),
    ]);

    // Two selected, one changed. A count of two would tell a manager they
    // had moved work that had not moved.
    expect(await assignOwner(acme, rep, ids, boss)).toBe(1);
  });

  it("unassigns when given nobody", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Dropped", boss));

    expect(await assignOwner(acme, rep, [id], null)).toBe(1);
    expect(await ownerOf(id)).toBeNull();
    // NULL to NULL is not a change, so a second pass reports nothing.
    expect(await assignOwner(acme, rep, [id], null)).toBe(0);
  });

  it("cannot touch another organisation's account", async () => {
    const mine = await asOrg(acme, (tx) => company(tx, acme, "Mine"));
    const theirs = await asOrg(other, (tx) => company(tx, other, "Theirs", otherRep));

    // Their id is in the array and the policy has already removed the row
    // from this statement's view, so it is changed neither way.
    expect(await assignOwner(acme, rep, [mine, theirs], boss)).toBe(1);
    expect(await ownerOf(theirs)).toBe(otherRep);
  });

  it("tells the new owner once for the whole batch", async () => {
    const ids = await asOrg(acme, async (tx) => [
      await company(tx, acme, "One"),
      await company(tx, acme, "Two"),
      await company(tx, acme, "Three"),
    ]);

    await assignOwner(acme, rep, ids, boss);

    const rows = await notifications();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.user_id)).toBe(boss);
    expect(rows[0]!.message).toBe("assigned you 3 accounts");
  });

  it("names the account when there is only one", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Globex"));

    await assignOwner(acme, rep, [id], boss);

    expect((await notifications())[0]!.message).toBe("assigned you Globex");
  });

  it("does not notify you about your own accounts", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Initech"));

    await assignOwner(acme, rep, [id], rep);

    expect(await ownerOf(id)).toBe(rep);
    expect(await notifications()).toHaveLength(0);
  });

  it("does nothing with an empty selection", async () => {
    expect(await assignOwner(acme, rep, [], boss)).toBe(0);
    expect(await notifications()).toHaveLength(0);
  });
});
