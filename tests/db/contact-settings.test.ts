import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, migrator, truncateAll, closeAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  saveContact,
  archiveContact,
  contactDetail,
  browseContacts,
  type ContactInput,
} from "@/lib/db/contact-management";
import { contactFilters } from "@/lib/contact-filters";
import {
  workspaceSettings,
  updateWorkspaceSettings,
  renameTeam,
} from "@/lib/db/workspace-settings";
import { listAudit } from "@/lib/db/audit";
let org: number, actor: number, other: number, company: number;
const input: ContactInput = {
  name: "A % person",
  email: "person@test.example",
  phone: "",
  title: "Buyer",
  companyId: null,
  isPrimary: false,
};
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('People','people','owner@people.test','Owner')`;
  org = Number(a.org_id);
  actor = Number(a.user_id);
  const [b] = await app<
    { org_id: string }[]
  >`SELECT * FROM app_signup('Other','other','other@people.test','Other')`;
  other = Number(b.org_id);
  const [c] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO companies(org_id,name) VALUES(${org},'Account') RETURNING id`,
  );
  company = Number(c.id);
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
async function create(overrides: Partial<ContactInput> = {}) {
  const r = await saveContact(org, actor, { ...input, ...overrides });
  if (!r.ok) throw new Error(r.error);
  return (await contactDetail(org, r.id))!.contact;
}
it("searches literal text, filters linked and primary contacts, and scopes details", async () => {
  const a = await create();
  await create({ name: "Linked", companyId: company, isPrimary: true });
  expect(
    (await browseContacts(org, contactFilters({ q: "%" }))).rows.map(
      (c) => c.id,
    ),
  ).toEqual([a.id]);
  expect(
    (await browseContacts(org, contactFilters({ company: "unlinked" }))).total,
  ).toBe(1);
  expect(
    (await browseContacts(org, contactFilters({ primary: "true" }))).total,
  ).toBe(1);
  expect(
    (await browseContacts(org, contactFilters({ page: "100" }))).total,
  ).toBe(2);
  expect((await browseContacts(other)).total).toBe(0);
  expect(await contactDetail(other, a.id)).toBeNull();
  expect(
    await saveContact(other, actor, { ...input, companyId: company }),
  ).toMatchObject({ ok: false });
});
it("replaces a primary atomically and rejects stale edits and conflicting restore", async () => {
  const a = await create({ companyId: company, isPrimary: true });
  await create({ name: "Replacement", companyId: company, isPrimary: true });
  expect((await contactDetail(org, a.id))!.contact.isPrimary).toBe(false);
  expect(
    await saveContact(
      org,
      actor,
      { ...input, name: "Stale" },
      { id: a.id, revision: a.revision },
    ),
  ).toMatchObject({ ok: false });
  const b = (await browseContacts(org, contactFilters({ primary: "true" })))
    .rows[0];
  expect(
    await archiveContact(org, actor, b.id, b.revision, true),
  ).toMatchObject({ ok: true });
  await create({ name: "Next primary", companyId: company, isPrimary: true });
  const archived = (await contactDetail(org, b.id))!.contact;
  expect(
    await archiveContact(org, actor, b.id, archived.revision, false),
  ).toMatchObject({ ok: false });
  expect(
    (await browseContacts(org, contactFilters({ archived: "true" }))).total,
  ).toBe(1);
});
it("records settings changes with actors and keeps workspace and team addresses stable", async () => {
  const settings = await workspaceSettings(org);
  expect(
    await updateWorkspaceSettings(org, actor, {
      ...settings,
      timezone: "Invalid/Zone",
    }),
  ).toMatchObject({ ok: false });
  expect(
    await updateWorkspaceSettings(org, actor, {
      ...settings,
      name: "Renamed",
      slug: "changed",
      timezone: "Africa/Cairo",
      weekStartsOn: 0,
    }),
  ).toMatchObject({ ok: true });
  expect(
    await updateWorkspaceSettings(org, actor, { ...settings, name: "Stale" }),
  ).toMatchObject({ ok: false });
  expect(await workspaceSettings(org)).toMatchObject({
    name: "Renamed",
    slug: "people",
    timezone: "Africa/Cairo",
    weekStartsOn: 0,
  });
  const events = await listAudit(org, "organisations");
  expect(events[0]).toMatchObject({
    actor_name: "Owner",
    after_data: { name: "Renamed", timezone: "Africa/Cairo" },
  });
  expect((await listAudit(other)).every((e) => e.actor_name !== "Owner")).toBe(
    true,
  );
  const [t] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO teams(org_id,name,slug) VALUES(${org},'Old','old') RETURNING id`,
  );
  expect(await renameTeam(org, actor, Number(t.id), "New", 1)).toMatchObject({
    ok: true,
  });
  const [stored] = await asOrg(
    org,
    (tx) =>
      tx<
        { name: string; slug: string }[]
      >`SELECT name,slug FROM teams WHERE id=${t.id}`,
  );
  expect(stored).toEqual({ name: "New", slug: "old" });
});
it("omits invitation credentials and does not audit timestamp-only updates", async () => {
  await migrator`INSERT INTO invitations(org_id,email,role,token_hash,invited_by,expires_at) VALUES(${org},'invite@test.example','member',repeat('a',64),${actor},now()+interval '1 day')`;
  const events = await listAudit(org, "invitations");
  expect(events).toHaveLength(1);
  expect(events[0].after_data).not.toHaveProperty("token_hash");
  const before = (await listAudit(org, "organisations")).length;
  await asOrg(
    org,
    (tx) => tx`UPDATE organisations SET updated_at=now() WHERE id=${org}`,
  );
  expect(await listAudit(org, "organisations")).toHaveLength(before);
});
