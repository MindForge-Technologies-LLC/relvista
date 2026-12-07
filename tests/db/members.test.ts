import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  changeMemberRole,
  listMembers,
  memberRole,
  removeMember,
} from "@/lib/db/org";

/**
 * Changing and revoking access.
 *
 * The rule worth testing hardest is the one the database owns: an
 * organisation must keep an owner. `app_keep_one_owner` has enforced it
 * since 0001, and these functions translate its exception rather than
 * re-implementing the check — so the tests confirm the translation happens
 * on both paths, demotion and removal.
 */

let acme: number;
let owner: number;
let other: number;
let otherOwner: number;

async function colleague(email: string, name: string, orgId: number, role: string) {
  const [user] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES (${email}, ${name}) RETURNING id`;
  const id = Number(user!.id);
  await migrator`
    INSERT INTO memberships (org_id, user_id, role) VALUES (${orgId}, ${id}, ${role})`;
  return id;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Acme Owner')`;
  acme = Number(a!.org_id);
  owner = Number(a!.user_id);

  const [b] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Other', 'other', 'owner@other.test', 'Other Owner')`;
  other = Number(b!.org_id);
  otherOwner = Number(b!.user_id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("changeMemberRole", () => {
  it("keeps an owner when two owners demote one another concurrently", async () => {
    const second = await colleague("second@acme.test", "Second", acme, "owner");
    const results = await Promise.all([
      changeMemberRole(acme, owner, second, "member"),
      changeMemberRole(acme, second, owner, "member"),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, reason: "last-owner" });
    expect((await listMembers(acme)).filter((m) => m.role === "owner")).toHaveLength(1);
  });
  it("changes a colleague's role", async () => {
    const rep = await colleague("rep@acme.test", "Rep", acme, "member");

    expect(await changeMemberRole(acme, owner, rep, "admin")).toEqual({ ok: true });
    expect(await memberRole(acme, rep)).toBe("admin");
  });

  it("treats a role somebody already holds as success", async () => {
    const rep = await colleague("same@acme.test", "Same", acme, "viewer");

    // The UPDATE matches nothing because of `IS DISTINCT FROM`. That is a
    // no-op, not a failure, and telling somebody their change failed when
    // the state is already what they asked for is just wrong.
    expect(await changeMemberRole(acme, owner, rep, "viewer")).toEqual({ ok: true });
  });

  it("reports somebody who is not a member", async () => {
    const stranger = await colleague("x@other.test", "Stranger", other, "member");

    expect(await changeMemberRole(acme, owner, stranger, "admin")).toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("refuses to demote the last owner", async () => {
    await colleague("rep@acme.test", "Rep", acme, "member");

    // The trigger raises; this is the translation of it.
    expect(await changeMemberRole(acme, owner, owner, "member")).toEqual({
      ok: false,
      reason: "last-owner",
    });
    expect(await memberRole(acme, owner)).toBe("owner");
  });

  it("allows demoting an owner once there is a second one", async () => {
    const second = await colleague("boss@acme.test", "Second", acme, "owner");

    expect(await changeMemberRole(acme, second, owner, "admin")).toEqual({ ok: true });
    expect(await memberRole(acme, owner)).toBe("admin");
  });

  it("cannot reach another organisation's member", async () => {
    expect(await changeMemberRole(acme, owner, otherOwner, "viewer")).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await memberRole(other, otherOwner)).toBe("owner");
  });
});

describe("removeMember", () => {
  it("ends access without deleting the person", async () => {
    const rep = await colleague("bye@acme.test", "Bye", acme, "member");

    expect(await removeMember(acme, owner, rep)).toEqual({ ok: true });
    expect((await listMembers(acme)).map((m) => m.id)).toEqual([owner]);

    // The user row survives, so deals and activities they touched still
    // name somebody.
    const [row] = await migrator<{ count: string }[]>`
      SELECT count(*) FROM users WHERE id = ${rep}`;
    expect(Number(row!.count)).toBe(1);
  });

  it("refuses to remove the last owner", async () => {
    await colleague("rep@acme.test", "Rep", acme, "member");

    expect(await removeMember(acme, owner, owner)).toEqual({
      ok: false,
      reason: "last-owner",
    });
    expect(await memberRole(acme, owner)).toBe("owner");
  });

  it("reports somebody who is already gone", async () => {
    const rep = await colleague("gone@acme.test", "Gone", acme, "member");
    await removeMember(acme, owner, rep);

    expect(await removeMember(acme, owner, rep)).toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("cannot remove another organisation's member", async () => {
    expect(await removeMember(acme, owner, otherOwner)).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await memberRole(other, otherOwner)).toBe("owner");
  });
});

describe("memberRole", () => {
  it("is null for somebody who is not here", async () => {
    expect(await memberRole(acme, otherOwner)).toBeNull();
  });
});
