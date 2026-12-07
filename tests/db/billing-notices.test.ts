import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  scheduleBillingNotices,
  TRIAL_ENDED_WINDOW_DAYS,
} from "@/lib/db/billing-notices";

/**
 * Billing emails to owners.
 *
 * What matters is what nobody is watching for: an owner told twice, a
 * colleague told about money that is not theirs to handle, an old abandoned
 * workspace told months later that its trial "has ended", or one workspace's
 * state leaking into another's notice.
 */

let acme: number;
let owner: number;
let rival: number;

beforeEach(async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_FROM", "crm@example.test");
  vi.stubEnv("CRM_ENCRYPTION_KEY", "ab".repeat(32));
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://crm.example.test");
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'owner@acme.test', 'Acme Owner')`;
  acme = Number(a!.org_id);
  owner = Number(a!.user_id);
  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'owner@rival.test', 'Rival Owner')`;
  rival = Number(r!.org_id);
  // An admin: trusted with settings, but billing mail goes to owners only.
  const [u] = await migrator<{ id: string }[]>`
    INSERT INTO users (email, name)
    VALUES ('editor@acme.test', 'Editor') RETURNING id`;
  await migrator`INSERT INTO memberships (org_id, user_id, role)
                 VALUES (${acme}, ${u!.id}, 'admin')`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await endPool();
  await closeAll();
});

async function ageWorkspace(org: number, days: number) {
  await migrator`UPDATE organisations SET created_at = now() - make_interval(days => ${days}::int)
                  WHERE id = ${org}`;
}

async function outbox(org: number) {
  return migrator<{ recipient: string; subject: string; dedupe_key: string }[]>`
    SELECT recipient, subject, dedupe_key FROM delivery_outbox
     WHERE org_id = ${org} AND kind = 'billing' ORDER BY id`;
}

it("says nothing early in a trial", async () => {
  expect(await scheduleBillingNotices(acme)).toBe(0);
  expect(await outbox(acme)).toEqual([]);
});

it("warns the owner, once, as the trial runs out", async () => {
  await ageWorkspace(acme, 12);
  expect(await scheduleBillingNotices(acme)).toBe(1);
  expect(await scheduleBillingNotices(acme)).toBe(0);
  const rows = await outbox(acme);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.recipient).toBe("owner@acme.test");
  expect(rows[0]!.subject).toMatch(/^Your trial ends/);
  expect(rows[0]!.dedupe_key).toBe(`billing:trial-ending:${owner}`);
  // The rival workspace is untouched by acme's sweep.
  expect(await outbox(rival)).toEqual([]);
});

it("tells the owner the trial ended, but not long after the fact", async () => {
  await ageWorkspace(acme, 15);
  expect(await scheduleBillingNotices(acme)).toBe(1);
  expect((await outbox(acme))[0]!.subject).toBe("Your trial has ended");

  await ageWorkspace(rival, 14 + TRIAL_ENDED_WINDOW_DAYS + 30);
  expect(await scheduleBillingNotices(rival)).toBe(0);
});

it("tells the owner about a failed payment once per billing period", async () => {
  await migrator`INSERT INTO subscriptions (org_id, stripe_customer_id, stripe_subscription_id, status, current_period_end)
                 VALUES (${acme}, 'cus_1', 'sub_1', 'past_due', '2026-12-01T00:00:00Z')`;
  expect(await scheduleBillingNotices(acme)).toBe(1);
  expect(await scheduleBillingNotices(acme)).toBe(0);
  await migrator`UPDATE subscriptions SET current_period_end = '2027-01-01T00:00:00Z' WHERE org_id = ${acme}`;
  expect(await scheduleBillingNotices(acme)).toBe(1);
  const subjects = (await outbox(acme)).map((r) => r.subject);
  expect(subjects).toEqual([
    "A payment for your workspace failed",
    "A payment for your workspace failed",
  ]);
});

it("tells the owner a subscription ended, and says nothing while active", async () => {
  await migrator`INSERT INTO subscriptions (org_id, stripe_customer_id, stripe_subscription_id, status)
                 VALUES (${acme}, 'cus_2', 'sub_2', 'active')`;
  expect(await scheduleBillingNotices(acme)).toBe(0);
  await migrator`UPDATE subscriptions SET status = 'canceled' WHERE org_id = ${acme}`;
  expect(await scheduleBillingNotices(acme)).toBe(1);
  expect((await outbox(acme))[0]!.subject).toBe("Your subscription has ended");
});

it("queues nothing when email is not configured", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  await ageWorkspace(acme, 12);
  expect(await scheduleBillingNotices(acme)).toBe(0);
  expect(await outbox(acme)).toEqual([]);
});
