import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  listFavorites,
  listViews,
  normaliseViewQuery,
  saveView,
  setFavorite,
  updateView,
} from "@/lib/db/saved-views";

/**
 * Saved views and favorites (migration 0055). What matters: a private view
 * is invisible to everyone else *by policy*, a shared view can only be
 * changed by its creator or an owner/admin, favorites are personal, and
 * nothing crosses workspaces.
 */

let acme: number, owner: number, member: number, rival: number, rivalOwner: number;

beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Owner')`;
  acme = Number(a!.org_id);
  owner = Number(a!.user_id);
  const [m] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name) VALUES ('member@acme.test', 'Member') RETURNING id`;
  member = Number(m!.id);
  await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${acme}, ${member}, 'member')`;
  const [r] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Rival', 'rival', 'owner@rival.test', 'Rival')`;
  rival = Number(r!.org_id);
  rivalOwner = Number(r!.user_id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("normalises a query: drops page and view, sorts keys, keeps filters", () => {
  expect(normaliseViewQuery("?stage=won&page=3&owner=2&view=9&q=")).toBe("owner=2&stage=won");
  expect(normaliseViewQuery("x=" + "a".repeat(2100))).toBeNull();
});

describe("views", () => {
  it("shares workspace views and hides private ones from everyone else", async () => {
    await saveView(acme, member, "member", { path: "/contacts", name: "Team", query: "q=a", visibility: "workspace" });
    await saveView(acme, member, "member", { path: "/contacts", name: "Mine", query: "q=b", visibility: "private" });
    expect((await listViews(acme, member, "/contacts")).map((v) => v.name)).toEqual(["Mine", "Team"]);
    // The owner sees only the shared one: the policy, not the query, hides it.
    expect((await listViews(acme, owner, "/contacts")).map((v) => v.name)).toEqual(["Team"]);
    expect(await listViews(rival, rivalOwner)).toEqual([]);
  });

  it("lets the creator or an owner change a shared view, but not another member", async () => {
    const made = await saveView(acme, owner, "owner", { path: "/tasks", name: "Overdue", query: "overdue=true", visibility: "workspace" });
    if (!made.ok) throw new Error(made.error);
    const denied = await updateView(acme, member, "member", made.id, 1, { kind: "rename", name: "Mine now" });
    expect(denied.ok).toBe(false);
    const ok = await updateView(acme, owner, "owner", made.id, 1, { kind: "query", query: "overdue=true&assignee=me" });
    expect(ok.ok).toBe(true);
    const stale = await updateView(acme, owner, "owner", made.id, 1, { kind: "rename", name: "x" });
    expect(stale.ok).toBe(false);
  });

  it("refuses viewers and bad input", async () => {
    expect((await saveView(acme, owner, "viewer", { path: "/tasks", name: "x", query: "", visibility: "workspace" })).ok).toBe(false);
    expect((await saveView(acme, owner, "owner", { path: "/settings", name: "x", query: "", visibility: "workspace" })).ok).toBe(false);
    expect((await saveView(acme, owner, "owner", { path: "/tasks", name: "  ", query: "", visibility: "workspace" })).ok).toBe(false);
  });
});

describe("favorites", () => {
  it("are personal, follow renames, and drop out when the record or view goes", async () => {
    const [c] = await migrator<{ id: string }[]>`
      INSERT INTO companies (org_id, name) VALUES (${acme}, 'Northwind') RETURNING id`;
    const company = Number(c!.id);
    const view = await saveView(acme, owner, "owner", { path: "/companies", name: "Big", query: "stage=won", visibility: "workspace" });
    if (!view.ok) throw new Error(view.error);

    expect((await setFavorite(acme, owner, "company", company, true)).ok).toBe(true);
    expect((await setFavorite(acme, owner, "company", company, true)).ok).toBe(true); // idempotent
    await setFavorite(acme, owner, "view", view.id, true);

    const mine = await listFavorites(acme, owner);
    expect(mine.map((f) => [f.kind, f.label, f.href])).toEqual([
      ["company", "Northwind", `/companies?company=${company}`],
      ["view", "Big", `/companies?stage=won&view=${view.id}`],
    ]);
    expect(await listFavorites(acme, member)).toEqual([]);

    await migrator`UPDATE companies SET name = 'Northwind Ltd' WHERE id = ${company}`;
    expect((await listFavorites(acme, owner))[0]!.label).toBe("Northwind Ltd");

    await updateView(acme, owner, "owner", view.id, 1, { kind: "archive" });
    await migrator`UPDATE companies SET deleted_at = now() WHERE id = ${company}`;
    expect(await listFavorites(acme, owner)).toEqual([]);
  });

  it("cannot pin another workspace's record or another person's private view", async () => {
    const [c] = await migrator<{ id: string }[]>`
      INSERT INTO companies (org_id, name) VALUES (${rival}, 'Theirs') RETURNING id`;
    expect((await setFavorite(acme, owner, "company", Number(c!.id), true)).ok).toBe(false);
    const priv = await saveView(acme, member, "member", { path: "/tasks", name: "Secret", query: "", visibility: "private" });
    if (!priv.ok) throw new Error(priv.error);
    expect((await setFavorite(acme, owner, "view", priv.id, true)).ok).toBe(false);
  });
});
