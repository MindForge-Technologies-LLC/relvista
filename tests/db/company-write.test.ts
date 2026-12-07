import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  app,
  asOrg,
  closeAll,
  migrator,
  truncateAll,
  type Sql,
} from "./harness";
import { endPool } from "@/lib/db/client";
import {
  archiveCompanies,
  listCompanies,
  restoreCompanies,
  updateCompany,
} from "@/lib/db/companies";

/**
 * Editing an account and taking it out of circulation.
 *
 * Until these existed the only mutable thing about a company was its owner,
 * and `deleted_at` was a column every query filtered on that nothing ever
 * set. The cases worth testing are the ones where an obvious implementation
 * is wrong: an edit that changes nothing must not write anything, archiving
 * twice must not move the timestamp, undo must restore exactly what was
 * archived, and neither may reach across a tenant boundary.
 */

let acme: number;
let rep: number;
let boss: number;
let other: number;
let otherRep: number;

async function company(
  tx: Sql,
  orgId: number,
  name: string,
  ownerId: number | null = null,
  segment: string | null = "SMB",
) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO companies (org_id, name, owner_id, segment)
    VALUES (${orgId}, ${name}, ${ownerId}, ${segment}) RETURNING id`;
  return Number(row!.id);
}

async function activitySubjects(companyId: number) {
  const rows = await migrator<{ subject: string }[]>`
    SELECT subject FROM activities WHERE company_id = ${companyId} ORDER BY id`;
  return rows.map((row) => row.subject);
}

async function notifications() {
  return migrator<
    { user_id: string | null; message: string; company_id: string | null }[]
  >`
    SELECT user_id, message, company_id FROM notifications ORDER BY id`;
}

async function stored(companyId: number) {
  const [row] = await migrator<
    {
      name: string;
      segment: string | null;
      owner_id: string | null;
      logo_url: string | null;
      updated_at: Date;
      deleted_at: Date | null;
    }[]
  >`
    SELECT name, segment, owner_id, logo_url, updated_at, deleted_at
      FROM companies WHERE id = ${companyId}`;
  return row!;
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

  // `users` is global and the application may not write it directly.
  const [second] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('boss@acme.test', 'Acme Boss') RETURNING id`;
  boss = Number(second!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${boss}, 'admin')`;
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("updateCompany", () => {
  it("saves the change and says what it was", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Northwnd"));

    const result = await updateCompany(acme, rep, id, {
      revision: 1,
      name: "Northwind",
      segment: "Enterprise",
      ownerId: null,
      logoUrl: null,
    });

    expect(result.ok).toBe(true);
    const row = await stored(id);
    expect(row.name).toBe("Northwind");
    expect(row.segment).toBe("Enterprise");

    // The log is specific enough to read a year later.
    const [subject] = await activitySubjects(id);
    expect(subject).toContain("renamed to Northwind");
    expect(subject).toContain("segment SMB → Enterprise");
  });

  it("writes nothing at all when nothing differs", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Contoso"));
    const before = await stored(id);

    const result = await updateCompany(acme, rep, id, {
      revision: 1,
      name: "Contoso",
      segment: "SMB",
      ownerId: null,
      logoUrl: null,
    });

    expect(result.ok).toBe(true);
    const after = await stored(id);
    // No activity, and `updated_at` has not moved — opening a form and
    // closing it again is not an edit.
    expect(await activitySubjects(id)).toEqual([]);
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
  });

  it("tells the new owner once, and only the new owner", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Fabrikam"));

    await updateCompany(acme, rep, id, {
      revision: 1,
      name: "Fabrikam",
      segment: "SMB",
      ownerId: boss,
      logoUrl: null,
    });

    const rows = await notifications();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.user_id)).toBe(boss);
    expect(rows[0]!.message).toContain("Fabrikam");
  });

  it("does not notify somebody who assigned the account to themselves", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Tailspin"));

    await updateCompany(acme, rep, id, {
      revision: 1,
      name: "Tailspin",
      segment: "SMB",
      ownerId: rep,
      logoUrl: null,
    });

    expect(await notifications()).toEqual([]);
  });

  it("cannot reach another tenant's company", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));

    const result = await updateCompany(acme, rep, theirs, {
      revision: 1,
      name: "Stolen",
      segment: "SMB",
      ownerId: null,
      logoUrl: null,
    });

    expect(result).toEqual({ ok: false, reason: "not-found" });
    expect((await stored(theirs)).name).toBe("Rival Co");
  });

  it("refuses to edit an archived company", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Gone"));
    await archiveCompanies(acme, rep, [id]);

    const result = await updateCompany(acme, rep, id, {
      revision: 1,
      name: "Back",
      segment: "SMB",
      ownerId: null,
      logoUrl: null,
    });

    expect(result).toEqual({ ok: false, reason: "not-found" });
  });
});

describe("archiveCompanies", () => {
  it("takes the account off every list without deleting it", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Initech"));

    const moved = await archiveCompanies(acme, rep, [id]);

    expect(moved).toEqual([{ id, name: "Initech" }]);
    expect((await listCompanies(acme)).rows).toEqual([]);
    // Still there, just stamped.
    expect((await stored(id)).deleted_at).not.toBeNull();
  });

  it("reports only the rows it actually moved", async () => {
    const [one, two] = await asOrg(acme, async (tx) => [
      await company(tx, acme, "One"),
      await company(tx, acme, "Two"),
    ]);

    await archiveCompanies(acme, rep, [one!]);
    const second = await archiveCompanies(acme, rep, [one!, two!]);

    // `one` was already archived, so an undo of this batch must not put it
    // back as though this click had archived it.
    expect(second).toEqual([{ id: two!, name: "Two" }]);
  });

  it("does not move the timestamp when archiving twice", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Twice"));

    await archiveCompanies(acme, rep, [id]);
    const first = (await stored(id)).deleted_at;
    await archiveCompanies(acme, rep, [id]);

    expect((await stored(id)).deleted_at).toEqual(first);
  });

  it("announces one event for a batch rather than one per account", async () => {
    const ids = await asOrg(acme, async (tx) => [
      await company(tx, acme, "A"),
      await company(tx, acme, "B"),
      await company(tx, acme, "C"),
    ]);

    await archiveCompanies(acme, rep, ids);

    const rows = await notifications();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.message).toBe("archived 3 accounts");
    // No link: it would open a panel for an account nobody can now read.
    expect(rows[0]!.company_id).toBeNull();
  });

  it("cannot archive another tenant's company", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));

    expect(await archiveCompanies(acme, rep, [theirs])).toEqual([]);
    expect((await stored(theirs)).deleted_at).toBeNull();
  });

  it("leaves the account's history behind it", async () => {
    const id = await asOrg(acme, async (tx) => {
      const companyId = await company(tx, acme, "Historic");
      await tx`
        INSERT INTO activities (org_id, company_id, user_id, kind, subject)
        VALUES (${acme}, ${companyId}, ${rep}, 'note', 'Kickoff call')`;
      return companyId;
    });

    await archiveCompanies(acme, rep, [id]);

    // The point of a soft delete: what happened with this account survives.
    expect(await activitySubjects(id)).toEqual(["Kickoff call"]);
  });
});

describe("restoreCompanies", () => {
  it("puts an archived account back on the list", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Returning"));
    await archiveCompanies(acme, rep, [id]);

    const back = await restoreCompanies(acme, rep, [id]);

    expect(back).toEqual([{ id, name: "Returning" }]);
    const listed = await listCompanies(acme);
    expect(listed.rows.map((row) => row.name)).toEqual(["Returning"]);
  });

  it("ignores a company that was never archived", async () => {
    const id = await asOrg(acme, (tx) => company(tx, acme, "Present"));

    expect(await restoreCompanies(acme, rep, [id])).toEqual([]);
  });

  it("cannot restore another tenant's archived company", async () => {
    const theirs = await asOrg(other, (tx) => company(tx, other, "Rival Co"));
    await archiveCompanies(other, otherRep, [theirs]);

    expect(await restoreCompanies(acme, rep, [theirs])).toEqual([]);
    expect((await stored(theirs)).deleted_at).not.toBeNull();
  });
});
