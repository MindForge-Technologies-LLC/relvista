import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  emailLogAddress,
  receiveEmailLog,
  rotateEmailLogAddress,
} from "@/lib/db/email-log";

// BCC logging replaces Gmail inbox sync (migration 0060). The token routes
// mail; the sender check is what authorises it.
let org: number, user: number;
const domain = "reply.example.test";
const tokenOf = (address: string) => address.slice(4, 36);
function inbound(email: Record<string, unknown>) {
  const fetch = vi.fn(async () =>
    Response.json({
      from: "Owner <owner@example.test>",
      to: ["Buyer <buyer@example.test>"],
      cc: [],
      subject: "Proposal",
      created_at: new Date(Date.now() - 60000).toISOString(),
      headers: {},
      ...email,
    }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const activities = () =>
  asOrg(
    org,
    (tx) =>
      tx`SELECT kind,subject,body,contact_id,company_id,user_id FROM activities ORDER BY id`,
  );
beforeEach(async () => {
  await truncateAll();
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("EMAIL_LOG_DOMAIN", domain);
  const [a] =
    await app`SELECT * FROM app_signup('CRM','crm','owner@example.test','Owner')`;
  org = Number(a.org_id);
  user = Number(a.user_id);
  await asOrg(
    org,
    (tx) =>
      tx`INSERT INTO companies(org_id,name) VALUES(${org},'Acme') RETURNING id`.then(
        ([c]) =>
          tx`INSERT INTO contacts(org_id,company_id,name,email) VALUES(${org},${c.id},'Buyer','Buyer@Example.test')`,
      ),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

it("issues one stable address per member, and none without a domain", async () => {
  const first = await emailLogAddress(org, user);
  expect(first).toMatch(/^log\+[a-f0-9]{32}@reply\.example\.test$/);
  expect(await emailLogAddress(org, user)).toBe(first);
  vi.stubEnv("EMAIL_LOG_DOMAIN", "");
  expect(await emailLogAddress(org, user)).toBeNull();
});

it("logs a BCC'd email against the matching contact once, without the body", async () => {
  const address = (await emailLogAddress(org, user))!;
  const fetch = inbound({});
  const event = { email_id: "m1", to: ["buyer@example.test"], bcc: [address] };
  await receiveEmailLog("evt-1", event);
  await receiveEmailLog("evt-1", event); // a webhook retry
  expect(fetch).toHaveBeenCalledTimes(2);
  const rows = await activities();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    kind: "email",
    subject: "Proposal",
    body: "Logged by BCC. To: buyer@example.test",
  });
  expect(Number(rows[0].user_id)).toBe(user);
  expect(rows[0].company_id).not.toBeNull();
});

it("finds the address in the envelope recipients when headers omit it", async () => {
  const address = (await emailLogAddress(org, user))!;
  inbound({});
  await receiveEmailLog("evt-env", {
    email_id: "m2",
    to: ["buyer@example.test"],
    received_for: [address],
  });
  expect(await activities()).toHaveLength(1);
});

it("ignores mail from anyone but the member, and automatic mail", async () => {
  const address = (await emailLogAddress(org, user))!;
  inbound({ from: "attacker@example.test" });
  await receiveEmailLog("evt-spoof", { email_id: "m3", bcc: [address] });
  inbound({ headers: { "Auto-Submitted": "auto-generated" } });
  await receiveEmailLog("evt-auto", { email_id: "m4", bcc: [address] });
  expect(await activities()).toHaveLength(0);
});

it("does nothing for mail not addressed to a log address", async () => {
  const fetch = inbound({});
  await receiveEmailLog("evt-other", {
    email_id: "m5",
    to: [`reply+${"a".repeat(32)}@${domain}`],
  });
  expect(fetch).not.toHaveBeenCalled();
});

it("stops resolving a replaced address", async () => {
  const old = (await emailLogAddress(org, user))!;
  await rotateEmailLogAddress(org, user);
  const fresh = (await emailLogAddress(org, user))!;
  expect(tokenOf(fresh)).not.toBe(tokenOf(old));
  inbound({});
  await receiveEmailLog("evt-old", { email_id: "m6", bcc: [old] });
  expect(await activities()).toHaveLength(0);
  await receiveEmailLog("evt-new", { email_id: "m7", bcc: [fresh] });
  expect(await activities()).toHaveLength(1);
});
