import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool, unscoped, withOrg } from "@/lib/db/client";
import { createWebhook } from "@/lib/db/webhooks";
import { createApiKey, intakeLead } from "@/lib/db/customer-api";
import { hashToken } from "@/lib/db/invitations";
import {
  createCustomField,
  readCustomFields,
  saveCustomFields,
} from "@/lib/db/custom-fields";
import { workspaceExportStream } from "@/lib/db/workspace-export";
import {
  createSequence,
  enrollSequence,
  scheduleSequences,
  unsubscribeSequence,
} from "@/lib/db/sequences";
import { deliverWorkspace, enqueueDelivery } from "@/lib/db/delivery";
import { recordDeliveryReceipt } from "@/lib/db/delivery-receipts";
import { bulkCompanySegment } from "@/lib/db/bulk-companies";
import { createDeal, dealDetail } from "@/lib/db/deals";
import { conversionAnalytics } from "@/lib/db/conversion-analytics";
let org: number, actor: number, rival: number, company: number, contact: number;
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<
    { org_id: string; user_id: string }[]
  >`SELECT * FROM app_signup('CRM','crm','crm@example.test','Rep')`;
  org = Number(a.org_id);
  actor = Number(a.user_id);
  const [b] = await app<
    { org_id: string }[]
  >`SELECT * FROM app_signup('Rival','rival','rival@example.test','Rival')`;
  rival = Number(b.org_id);
  const [c] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO companies(org_id,name) VALUES(${org},'Customer') RETURNING id`,
  );
  company = Number(c.id);
  const [p] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`INSERT INTO contacts(org_id,company_id,name,email) VALUES(${org},${company},'Buyer','buyer@example.test') RETURNING id`,
  );
  contact = Number(p.id);
  vi.stubEnv("CRM_ENCRYPTION_KEY", "ab".repeat(32));
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("EMAIL_FROM", "sales@example.test");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://crm.example.test");
  vi.stubEnv("EMAIL_POSTAL_ADDRESS", "Example business address");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
async function api() {
  const key = await createApiKey(org, actor, "Website");
  if (!key.ok) throw Error(key.error);
  const identity = await unscoped.apiIdentity(await hashToken(key.token));
  expect(identity).not.toBeNull();
  return identity!;
}
async function sequence() {
  await createSequence(org, actor, "Follow-up", [
    { subject: "Hello", body: "Requested follow-up", delayDays: 0 },
  ]);
  const [s] = await asOrg(
    org,
    (tx) =>
      tx<
        { id: string }[]
      >`UPDATE email_sequences SET paused=false RETURNING id`,
  );
  return Number(s.id);
}
describe("platform workflows", () => {
  it("queues webhook events atomically and rolls them back with failed writes", async () => {
    vi.stubEnv("CRM_WEBHOOK_HOSTS", "events.example.test");
    expect(
      (
        await createWebhook(
          org,
          actor,
          "https://events.example.test/crm",
          "json",
        )
      ).ok,
    ).toBe(true);
    await expect(
      withOrg(
        org,
        async (tx) => {
          await tx.query(
            "INSERT INTO companies(org_id,name) VALUES($1,'Rolled back')",
            [org],
          );
          expect(
            (await tx.query("SELECT id FROM webhook_deliveries")).rowCount,
          ).toBe(1);
          throw Error("rollback");
        },
        actor,
      ),
    ).rejects.toThrow("rollback");
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM webhook_deliveries`),
    ).toHaveLength(0);
    await withOrg(
      org,
      async (tx) => {
        await tx.query(
          "INSERT INTO companies(org_id,name) VALUES($1,'Committed')",
          [org],
        );
      },
      actor,
    );
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM webhook_deliveries`),
    ).toHaveLength(1);
    expect(
      await asOrg(rival, (tx) => tx`SELECT id FROM webhook_deliveries`),
    ).toHaveLength(0);
  });

  it("validates every bulk revision before changing any segment", async () => {
    const [second] = await asOrg(
      org,
      (tx) =>
        tx<
          { id: string }[]
        >`INSERT INTO companies(org_id,name) VALUES(${org},'Second') RETURNING id`,
    );
    const records = [
      { id: company, revision: 1 },
      { id: Number(second.id), revision: 1 },
    ];
    await asOrg(
      org,
      (tx) => tx`UPDATE companies SET name='Changed' WHERE id=${company}`,
    );
    expect(
      (await bulkCompanySegment(org, actor, records, "Enterprise")).ok,
    ).toBe(false);
    expect(
      await asOrg(
        org,
        (tx) => tx`SELECT id FROM companies WHERE segment='Enterprise'`,
      ),
    ).toHaveLength(0);
    expect(
      (
        await bulkCompanySegment(
          org,
          actor,
          [{ id: company, revision: 2 }, records[1]],
          "Enterprise",
        )
      ).ok,
    ).toBe(true);
  });
  it("records closure when a deal is created directly in a won stage", async () => {
    await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
    const [stage] = await asOrg(
      org,
      (tx) =>
        tx<
          { id: string }[]
        >`SELECT id FROM pipeline_stages WHERE outcome='won' LIMIT 1`,
    );
    const result = await createDeal(org, actor, {
      companyId: company,
      stageId: Number(stage.id),
      ownerId: null,
      name: "Won",
      valueMinor: 10025,
      probability: 100,
      expectedClose: null,
    });
    expect(result.ok).toBe(true);
    if (result.ok)
      expect((await dealDetail(org, result.dealId))?.closedAt).toBeTruthy();
  });

  it("deduplicates concurrent API requests and rejects key reuse for other data", async () => {
    const identity = await api();
    const results = await Promise.all([
      intakeLead(identity, "event-1", { name: "Buyer" }),
      intakeLead(identity, "event-1", { name: "Buyer" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(
      (await intakeLead(identity, "event-1", { name: "Other" })).status,
    ).toBe(409);
    const rows = await asOrg(org, (tx) => tx`SELECT id FROM leads`);
    expect(rows).toHaveLength(1);
    expect(
      (
        await intakeLead({ ...identity, orgId: rival }, "event-2", {
          name: "Buyer",
        })
      ).status,
    ).toBe(401);
  });
  it("revokes API identity and limits requests atomically", async () => {
    const identity = await api();
    await asOrg(
      org,
      (tx) =>
        tx`INSERT INTO api_usage(org_id,key_id,minute,requests) VALUES(${org},${identity.keyId},date_trunc('minute',now()),60)`,
    );
    expect(
      (await intakeLead(identity, "limited", { name: "Buyer" })).status,
    ).toBe(429);
    await asOrg(org, (tx) => tx`UPDATE api_keys SET revoked_at=now()`);
    expect(
      (await intakeLead(identity, "revoked", { name: "Buyer" })).status,
    ).toBe(401);
  });
  it("validates all custom fields before writing and rejects stale revisions", async () => {
    await createCustomField(org, actor, "companies", "Tier", "choice", [
      "Gold",
      "Silver",
    ]);
    await createCustomField(org, actor, "companies", "Score", "number", []);
    const fields = await readCustomFields(org, "companies", company);
    const values = fields.map((f) => ({
      fieldId: f.id,
      revision: 0,
      value: f.kind === "choice" ? "Gold" : "12.5",
    }));
    expect(
      (
        await saveCustomFields(org, actor, "companies", company, [
          values[0],
          { ...values[1], value: "bad" },
        ])
      ).ok,
    ).toBe(false);
    expect(
      (await readCustomFields(org, "companies", company)).every(
        (f) => f.revision === 0,
      ),
    ).toBe(true);
    expect(
      (await saveCustomFields(org, actor, "companies", company, values)).ok,
    ).toBe(true);
    expect(
      (await saveCustomFields(org, actor, "companies", company, values)).ok,
    ).toBe(false);
    expect(await readCustomFields(rival, "companies", company)).toEqual([]);
  });
  it("streams records across batch boundaries without credentials or foreign data", async () => {
    await asOrg(
      org,
      (tx) =>
        tx`INSERT INTO companies(org_id,name) SELECT ${org},'Batch '||g FROM generate_series(1,510) g`,
    );
    const data = await new Response(workspaceExportStream(org)).json();
    expect(data.companies).toHaveLength(511);
    expect(data.contacts).toHaveLength(1);
    expect(data.workspace.id).toBe(org);
    expect(JSON.stringify(data)).not.toContain("unsubscribe_token");
  });
  it("requires consent and stops queued messages on unsubscribe", async () => {
    const s = await sequence();
    expect((await enrollSequence(org, actor, s, contact, "", false)).ok).toBe(
      false,
    );
    expect(
      (
        await enrollSequence(
          org,
          actor,
          s,
          contact,
          "Requested on signup",
          true,
        )
      ).ok,
    ).toBe(true);
    expect(await scheduleSequences(org)).toBe(1);
    expect(await scheduleSequences(org)).toBe(0);
    const [enrollment] = await asOrg(
      org,
      (tx) => tx<{ id: string }[]>`SELECT id FROM sequence_enrollments`,
    );
    await unsubscribeSequence(org, Number(enrollment.id));
    const send = vi.fn(async () => "provider-test");
    expect(await deliverWorkspace(org, send)).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(
      (await enrollSequence(org, actor, s, contact, "Again", true)).ok,
    ).toBe(false);
  });
  it("sends once and distinguishes delivery receipts from provider acceptance", async () => {
    await withOrg(org, (tx) =>
      enqueueDelivery(tx, org, {
        kind: "digest",
        key: "example",
        recipient: "buyer@example.test",
        subject: "Review",
        body: "Test",
      }),
    );
    const send = vi.fn(async () => "provider-test");
    expect(await deliverWorkspace(org, send)).toBe(1);
    expect(await deliverWorkspace(org, send)).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    const identity = await unscoped.deliveryIdentity("provider-test");
    expect(identity?.orgId).toBe(org);
    expect(
      await recordDeliveryReceipt(
        rival,
        identity!.id,
        "wrong",
        "email.delivered",
      ),
    ).toBe(false);
    await recordDeliveryReceipt(
      org,
      identity!.id,
      "receipt-1",
      "email.delivered",
    );
    await recordDeliveryReceipt(
      org,
      identity!.id,
      "receipt-1",
      "email.delivered",
    );
    const [row] = await asOrg(
      org,
      (tx) =>
        tx<
          { delivered_at: Date; payload: string }[]
        >`SELECT delivered_at,payload FROM delivery_outbox`,
    );
    expect(row.delivered_at).toBeTruthy();
    expect(row.payload).toBe("");
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM delivery_receipts`),
    ).toHaveLength(1);
    await recordDeliveryReceipt(
      org,
      identity!.id,
      "receipt-2",
      "email.bounced",
    );
    expect(
      await asOrg(org, (tx) => tx`SELECT id FROM email_suppressions`),
    ).toHaveLength(1);
  });
  it("executes conversion metrics with empty and active data", async () => {
    expect(await conversionAnalytics(org)).toEqual({ sources: [], stages: [] });
    await asOrg(org, (tx) => tx`SELECT app_seed_default_pipeline(${org})`);
    await asOrg(
      org,
      (tx) =>
        tx`INSERT INTO deals(org_id,company_id,pipeline_id,stage_id,name,value_minor) SELECT ${org},${company},pipeline_id,id,'Deal',10025 FROM pipeline_stages ORDER BY position LIMIT 1`,
    );
    const result = await conversionAnalytics(org);
    expect(result.stages).toHaveLength(1);
    expect(result.stages[0].visits).toBe(1);
  });
});
