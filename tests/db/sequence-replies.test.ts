import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool, unscoped } from "@/lib/db/client";
import {
  createSequence,
  enrollSequence,
  scheduleSequences,
} from "@/lib/db/sequences";
import { deliverWorkspace } from "@/lib/db/delivery";
import {
  recordSequenceReply,
  receiveSequenceReply,
} from "@/lib/db/sequence-replies";
let org: number, user: number, enrollment: number, token: string;
beforeEach(async () => {
  await truncateAll();
  vi.stubEnv("CRM_ENCRYPTION_KEY", "ab".repeat(32));
  vi.stubEnv("RESEND_API_KEY", "test");
  vi.stubEnv("EMAIL_FROM", "sales@example.test");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://crm.example.test");
  vi.stubEnv("EMAIL_POSTAL_ADDRESS", "Business address");
  vi.stubEnv("RESEND_REPLY_DOMAIN", "reply.example.test");
  const [a] =
    await app`SELECT * FROM app_signup('CRM','crm','owner@example.test','Owner')`;
  org = Number(a.org_id);
  user = Number(a.user_id);
  const [c] = await asOrg(
    org,
    (tx) =>
      tx`INSERT INTO contacts(org_id,name,email) VALUES(${org},'Buyer','buyer@example.test') RETURNING id`,
  );
  await createSequence(org, user, "Followup", [
    { subject: "Hello", body: "Requested", delayDays: 0 },
    { subject: "Again", body: "Followup", delayDays: 0 },
  ]);
  const [s] = await asOrg(
    org,
    (tx) => tx`UPDATE email_sequences SET paused=false RETURNING id`,
  );
  expect(
    (
      await enrollSequence(
        org,
        user,
        Number(s.id),
        Number(c.id),
        "Requested",
        true,
      )
    ).ok,
  ).toBe(true);
  await scheduleSequences(org);
  const [e] = await asOrg(
    org,
    (tx) => tx`SELECT id,reply_token FROM sequence_enrollments`,
  );
  enrollment = Number(e.id);
  token = String(e.reply_token);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});
it("requires a prior send and matching recipient, then cancels queued followups idempotently", async () => {
  expect(
    await recordSequenceReply(
      org,
      enrollment,
      "early",
      "buyer@example.test",
      new Date().toISOString(),
    ),
  ).toBe(false);
  const send = vi.fn(async () => "sent-1");
  await deliverWorkspace(org, send);
  expect(send.mock.calls.length).toBe(1);
  await scheduleSequences(org);
  expect(
    await recordSequenceReply(
      org,
      enrollment,
      "wrong",
      "someone@example.test",
      new Date().toISOString(),
    ),
  ).toBe(false);
  expect(await unscoped.sequenceReplyIdentity(token)).toMatchObject({
    orgId: org,
    id: enrollment,
  });
  expect(
    await recordSequenceReply(
      org,
      enrollment,
      "reply-1",
      "Buyer <buyer@example.test>",
      new Date().toISOString(),
    ),
  ).toBe(true);
  expect(
    await recordSequenceReply(
      org,
      enrollment,
      "reply-1",
      "buyer@example.test",
      new Date().toISOString(),
    ),
  ).toBe(true);
  expect(
    (await asOrg(org, (tx) => tx`SELECT status FROM sequence_enrollments`))[0]
      .status,
  ).toBe("replied");
  expect(
    await asOrg(
      org,
      (tx) => tx`SELECT id FROM delivery_outbox WHERE status='pending'`,
    ),
  ).toHaveLength(0);
  expect(
    await asOrg(org, (tx) => tx`SELECT id FROM sequence_reply_receipts`),
  ).toHaveLength(1);
});
it("ignores automatic responses and unrelated receiving addresses", async () => {
  await deliverWorkspace(org, async () => "sent-1");
  const fetch = vi.fn(async () =>
    Response.json({ headers: { "Auto-Submitted": "auto-replied" } }),
  );
  vi.stubGlobal("fetch", fetch);
  await receiveSequenceReply("auto", {
    email_id: "mail",
    from: "buyer@example.test",
    to: [`reply+${token}@reply.example.test`],
    created_at: new Date().toISOString(),
  });
  expect(
    (await asOrg(org, (tx) => tx`SELECT status FROM sequence_enrollments`))[0]
      .status,
  ).toBe("active");
  await receiveSequenceReply("unrelated", { to: ["hello@example.test"] });
  expect(fetch).toHaveBeenCalledTimes(1);
});
