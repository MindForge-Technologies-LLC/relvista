import { afterAll, beforeEach, expect, it } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool, unscoped } from "@/lib/db/client";
import {
  leadForms,
  publicLeadForm,
  saveLeadForm,
  setLeadFormEnabled,
  submitLeadForm,
} from "@/lib/db/lead-forms";
import type { LeadFormInput } from "@/lib/lead-forms";
let org: number, user: number, rival: number;
const input: LeadFormInput = {
  title: "Contact sales",
  description: "Tell us more",
  source: "Website",
  ownerId: null,
  showCompany: false,
  showNotes: true,
  privacyUrl: "https://example.test/privacy",
  successMessage: "Thank you",
};
const enquiry = {
  name: "Buyer",
  email: "buyer@example.test",
  companyName: "Must be ignored",
  notes: "Please call",
  source: "Forged",
  ownerId: 999,
};
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('CRM','crm','rep@example.test','Rep')`;
  org = Number(a.org_id);
  user = Number(a.user_id);
  const [b] = await app<
    { org_id: string }[]
  >`SELECT * FROM app_signup('Other','other','other@example.test','Other')`;
  rival = Number(b.org_id);
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
async function published() {
  expect((await saveLeadForm(org, user, { ...input, ownerId: user })).ok).toBe(
    true,
  );
  const f = (await leadForms(org))[0];
  expect((await setLeadFormEnabled(org, user, f.id, f.revision, true)).ok).toBe(
    true,
  );
  return f;
}
it("hides drafts and exposes only public copy when published", async () => {
  await saveLeadForm(org, user, input);
  const f = (await leadForms(org))[0];
  expect(await publicLeadForm(f.publicId)).toBeNull();
  expect(await unscoped.leadFormIdentity(f.publicId)).toBeNull();
  await setLeadFormEnabled(org, user, f.id, f.revision, true);
  const publicForm = await publicLeadForm(f.publicId);
  expect(publicForm?.title).toBe("Contact sales");
  expect(publicForm).not.toHaveProperty("orgId");
  expect(publicForm).not.toHaveProperty("ownerId");
  expect(await leadForms(rival)).toEqual([]);
});
it("rejects stale edits and foreign IDs before changing form configuration", async () => {
  const f = await published();
  expect(
    (
      await saveLeadForm(
        org,
        user,
        { ...input, title: "Stale" },
        { id: f.id, revision: f.revision },
      )
    ).ok,
  ).toBe(false);
  expect(
    (await saveLeadForm(rival, user, input, { id: f.id, revision: 2 })).ok,
  ).toBe(false);
  expect((await setLeadFormEnabled(rival, user, f.id, 2, false)).ok).toBe(
    false,
  );
  expect(
    (
      await saveLeadForm(org, user, {
        ...input,
        privacyUrl: "javascript:alert(1)",
      })
    ).ok,
  ).toBe(false);
});
it("deduplicates simultaneous retries and uses configured routing, not posted fields", async () => {
  const f = await published();
  const key = "submission-000000001";
  const results = await Promise.all([
    submitLeadForm(f.publicId, key, enquiry),
    submitLeadForm(f.publicId, key, enquiry),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  const rows = await asOrg(
    org,
    (tx) =>
      tx<
        { source: string; company_name: string; owner_id: string }[]
      >`SELECT source,company_name,owner_id FROM leads`,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    source: "Website",
    company_name: "",
    owner_id: String(user),
  });
  expect(
    (await submitLeadForm(f.publicId, key, { ...enquiry, name: "Another" }))
      .status,
  ).toBe(409);
  expect(
    await asOrg(org, (tx) => tx`SELECT id FROM sequence_enrollments`),
  ).toHaveLength(0);
});
it("limits submissions and rejects malformed input", async () => {
  const f = await published();
  await asOrg(
    org,
    (tx) =>
      tx`INSERT INTO lead_form_usage(org_id,form_id,minute,requests) VALUES(${org},${f.id},date_trunc('minute',now()),20)`,
  );
  expect(
    (await submitLeadForm(f.publicId, "submission-000000002", enquiry)).status,
  ).toBe(429);
  expect(
    (
      await submitLeadForm(f.publicId, "submission-000000003", {
        ...enquiry,
        email: "bad",
      })
    ).status,
  ).toBe(400);
  expect(await asOrg(org, (tx) => tx`SELECT id FROM leads`)).toHaveLength(0);
});
it("stops public intake when paused or when the publisher loses access", async () => {
  const f = await published();
  await setLeadFormEnabled(org, user, f.id, 2, false);
  expect(
    (await submitLeadForm(f.publicId, "submission-000000004", enquiry)).status,
  ).toBe(404);
  await setLeadFormEnabled(org, user, f.id, 3, true);
  const [colleague] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('Successor','successor','successor@example.test','Successor')`;
  await asOrg(
    org,
    (tx) =>
      tx`INSERT INTO memberships(org_id,user_id,role) VALUES(${org},${colleague.user_id},'owner')`,
  );
  await asOrg(
    org,
    (tx) => tx`UPDATE memberships SET role='viewer' WHERE user_id=${user}`,
  );
  expect(await publicLeadForm(f.publicId)).toBeNull();
  expect(
    (await submitLeadForm(f.publicId, "submission-000000005", enquiry)).status,
  ).toBe(404);
});
it("does not collect enquiries for an expired workspace", async () => {
  const f = await published();
  await asOrg(
    org,
    (tx) => tx`UPDATE organisations SET created_at=now()-interval '30 days'`,
  );
  expect(await publicLeadForm(f.publicId)).toBeNull();
  expect(
    (await submitLeadForm(f.publicId, "submission-000000006", enquiry)).status,
  ).toBe(404);
});
