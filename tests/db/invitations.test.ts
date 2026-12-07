import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  acceptInvitation,
  createInvitation,
  hashToken,
  listInvitations,
  previewInvitation,
  revokeInvitation,
} from "@/lib/db/invitations";

/**
 * Invitations.
 *
 * The cases that matter are the ones where a careless implementation hands
 * somebody access they should not have: a forwarded link redeemed by the
 * wrong person, a revoked link that still works, a second live link for one
 * address so revoking the visible one revokes nothing, and an invitation
 * that mints an owner.
 */

let acme: number;
let rep: number;
let other: number;
let otherRep: number;

/** A user who exists but is in no organisation — an invitee. */
async function person(email: string, name: string) {
  const [row] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES (${email}, ${name}) RETURNING id`;
  return Number(row!.id);
}

async function membershipRole(orgId: number, userId: number) {
  const [row] = await migrator<{ role: string }[]>`
    SELECT role FROM memberships
     WHERE org_id = ${orgId} AND user_id = ${userId} AND deleted_at IS NULL`;
  return row?.role ?? null;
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
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("createInvitation", () => {
  it("stores a hash and never the token", async () => {
    const result = await createInvitation(acme, rep, "new@acme.test", "member");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const rows = await migrator<{ token_hash: string }[]>`
      SELECT token_hash FROM invitations`;

    expect(rows[0]!.token_hash).toBe(await hashToken(result.token));
    // The plaintext is nowhere in the row.
    expect(rows[0]!.token_hash).not.toBe(result.token);
  });

  it("refuses a second live invitation for the same address", async () => {
    await createInvitation(acme, rep, "dup@acme.test", "member");
    const second = await createInvitation(acme, rep, "dup@acme.test", "viewer");

    // Otherwise revoking the link on screen leaves the other one working.
    expect(second).toEqual({ ok: false, reason: "already-invited" });
  });

  it("allows a new invitation once the first is revoked", async () => {
    const first = await createInvitation(acme, rep, "again@acme.test", "member");
    if (!first.ok) throw new Error("setup");
    await revokeInvitation(acme, rep, first.invitation.id);

    const second = await createInvitation(acme, rep, "again@acme.test", "admin");
    expect(second.ok).toBe(true);
  });

  it("refuses somebody who is already a member", async () => {
    const result = await createInvitation(acme, rep, "rep@acme.test", "member");
    expect(result).toEqual({ ok: false, reason: "already-a-member" });
  });

  it("cannot mint an owner", async () => {
    // The role check on the column is the backstop behind the action's own
    // validation: ownership is transferred, never handed out by a link.
    await expect(
      migrator`
        INSERT INTO invitations (org_id, email, role, token_hash, expires_at)
        VALUES (${acme}, 'boss@acme.test', 'owner', ${"a".repeat(64)}, now() + interval '1 day')`,
    ).rejects.toThrow(/invitations_role_invitable/);
  });

  it("is scoped to the organisation that issued it", async () => {
    await createInvitation(acme, rep, "mine@acme.test", "member");
    await createInvitation(other, otherRep, "theirs@other.test", "member");

    const mine = await listInvitations(acme);
    expect(mine.map((row) => row.email)).toEqual(["mine@acme.test"]);
  });
});

describe("previewInvitation", () => {
  it("names the workspace without needing a scope", async () => {
    const created = await createInvitation(acme, rep, "look@acme.test", "admin");
    if (!created.ok) throw new Error("setup");

    const preview = await previewInvitation(created.token);

    expect(preview).toMatchObject({
      status: "ok",
      orgName: "Acme",
      email: "look@acme.test",
      role: "admin",
    });
  });

  it("reports a token nobody issued as missing", async () => {
    expect(await previewInvitation("f".repeat(64))).toEqual({ status: "missing" });
  });
});

describe("acceptInvitation", () => {
  it("adds the membership with the invited role", async () => {
    const created = await createInvitation(acme, rep, "joiner@acme.test", "viewer");
    if (!created.ok) throw new Error("setup");
    const joiner = await person("joiner@acme.test", "Joiner");

    const result = await acceptInvitation(created.token, joiner);

    expect(result).toMatchObject({ status: "ok", orgId: acme, role: "viewer" });
    expect(await membershipRole(acme, joiner)).toBe("viewer");
  });

  it("refuses somebody the invitation was not addressed to", async () => {
    const created = await createInvitation(acme, rep, "intended@acme.test", "member");
    if (!created.ok) throw new Error("setup");
    const stranger = await person("stranger@elsewhere.test", "Stranger");

    const result = await acceptInvitation(created.token, stranger);

    // A link can be forwarded; possession alone must not be enough.
    expect(result).toEqual({ status: "wrong-email" });
    expect(await membershipRole(acme, stranger)).toBeNull();
  });

  it("matches the address regardless of case", async () => {
    const created = await createInvitation(acme, rep, "mixed@acme.test", "member");
    if (!created.ok) throw new Error("setup");
    const joiner = await person("Mixed@Acme.Test", "Mixed");

    expect(await acceptInvitation(created.token, joiner)).toMatchObject({
      status: "ok",
    });
  });

  it("cannot be used twice", async () => {
    const created = await createInvitation(acme, rep, "once@acme.test", "member");
    if (!created.ok) throw new Error("setup");
    const joiner = await person("once@acme.test", "Once");

    await acceptInvitation(created.token, joiner);
    expect(await acceptInvitation(created.token, joiner)).toEqual({
      status: "accepted",
    });
  });

  it("refuses a revoked invitation", async () => {
    const created = await createInvitation(acme, rep, "gone@acme.test", "member");
    if (!created.ok) throw new Error("setup");
    const joiner = await person("gone@acme.test", "Gone");
    await revokeInvitation(acme, rep, created.invitation.id);

    expect(await acceptInvitation(created.token, joiner)).toEqual({
      status: "revoked",
    });
    expect(await membershipRole(acme, joiner)).toBeNull();
  });

  it("refuses an expired invitation", async () => {
    const created = await createInvitation(acme, rep, "old@acme.test", "member");
    if (!created.ok) throw new Error("setup");
    const joiner = await person("old@acme.test", "Old");

    await migrator`
      UPDATE invitations SET expires_at = now() - interval '1 day'
       WHERE id = ${created.invitation.id}`;

    expect(await acceptInvitation(created.token, joiner)).toEqual({
      status: "expired",
    });
    expect(await membershipRole(acme, joiner)).toBeNull();
  });
});

describe("revokeInvitation", () => {
  it("withdraws a pending invitation", async () => {
    const created = await createInvitation(acme, rep, "bye@acme.test", "member");
    if (!created.ok) throw new Error("setup");

    expect(await revokeInvitation(acme, rep, created.invitation.id)).toBe(true);
    const [row] = await listInvitations(acme);
    expect(row!.status).toBe("revoked");
  });

  it("cannot withdraw one that has already been accepted", async () => {
    const created = await createInvitation(acme, rep, "used@acme.test", "member");
    if (!created.ok) throw new Error("setup");
    const joiner = await person("used@acme.test", "Used");
    await acceptInvitation(created.token, joiner);

    // Revoking is not a way to remove somebody who is already inside.
    expect(await revokeInvitation(acme, rep, created.invitation.id)).toBe(false);
    expect(await membershipRole(acme, joiner)).toBe("member");
  });

  it("cannot withdraw another organisation's invitation", async () => {
    const created = await createInvitation(other, otherRep, "x@other.test", "member");
    if (!created.ok) throw new Error("setup");

    expect(await revokeInvitation(acme, rep, created.invitation.id)).toBe(false);
    expect((await listInvitations(other))[0]!.status).toBe("pending");
  });
});
