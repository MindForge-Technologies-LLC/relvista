import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { billingFor, featureError, recordStripeCustomer } from "@/lib/db/billing";
import { reconcileBillingEvent } from "@/lib/db/billing-reconciliation";

const auth = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock("@/lib/auth/context", () => ({ requireContext: auth.context, currentDbUser: vi.fn() }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
import { createAutomationAction } from "@/app/actions/automations";
import { createApiKeyAction } from "@/app/actions/customer-api";
import { createInvitationAction } from "@/app/actions/invitations";

let org: number, actor: number;
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string; user_id: string }[]>`SELECT * FROM app_signup('Plans', 'plans', 'owner@example.test', 'Owner')`;
  org = Number(a!.org_id);
  actor = Number(a!.user_id);
  auth.context.mockResolvedValue({ user: { id: actor, email: "owner@example.test" }, org: { id: org, role: "owner", slug: "plans", name: "Plans" } });
});
afterAll(async () => { await Promise.all([closeAll(), endPool()]); });

const expire = () => migrator`UPDATE organisations SET created_at = now() - interval '15 days' WHERE id = ${org}`;
let made = 0;
async function addEditors(n: number) {
  for (let i = 0; i < n; i++) {
    const [u] = await migrator<{ id: string }[]>`INSERT INTO users (email, name) VALUES (${`editor${made++}@example.test`}, 'Editor') RETURNING id`;
    await migrator`INSERT INTO memberships (org_id, user_id, role) VALUES (${org}, ${u!.id}, 'member')`;
  }
}
async function subscribe(plan: "standard" | "premium") {
  await recordStripeCustomer(org, "cus_plans");
  await reconcileBillingEvent("cus_plans", `evt_${plan}`, async () => ({
    customerId: "cus_plans", subscriptionId: "sub_plans", status: "active", plan, seats: 1,
    periodEnd: "2030-01-01T00:00:00Z", cancelAtPeriodEnd: false,
  }));
}

describe("plans on the server", () => {
  it("refuses Premium features on Free at the action boundary, whatever the payload", async () => {
    await expire();
    expect(await createAutomationAction(null as never)).toMatchObject({ ok: false, error: expect.stringContaining("Premium plan") });
    expect(await createApiKeyAction(null as never, null as never)).toMatchObject({ ok: false, error: expect.stringContaining("Premium plan") });
  });

  it("allows them during the Premium trial", async () => {
    expect(await featureError(org, "automations")).toBeNull();
    expect(await featureError(org, "api")).toBeNull();
  });

  it("records the plan from Stripe and grants what it includes", async () => {
    await subscribe("standard");
    expect(await billingFor(org)).toMatchObject({ state: "active", plan: "standard", writable: true, editorLimit: null });
    expect(await featureError(org, "reports")).toBeNull();
    expect(await featureError(org, "automations")).toContain("Premium plan");
    await reconcileBillingEvent("cus_plans", "evt_upgrade", async () => ({
      customerId: "cus_plans", subscriptionId: "sub_plans", status: "active", plan: "premium", seats: 1,
      periodEnd: "2030-01-01T00:00:00Z", cancelAtPeriodEnd: false,
    }));
    expect((await billingFor(org)).plan).toBe("premium");
  });

  it("stops inviting editors at the Free limit, counting open invitations, but always allows viewers", async () => {
    await expire();
    await addEditors(1); // owner + 1 = 2 editors
    const first = await createInvitationAction("third@example.test", "member");
    // Invitations need delivery configured; the seat check runs before it either way.
    if (first.ok) {
      expect(await createInvitationAction("fourth@example.test", "member")).toMatchObject({ ok: false, error: expect.stringContaining("Free plan") });
    } else {
      expect(first.error).not.toContain("Free plan");
    }
    await addEditors(1);
    expect(await createInvitationAction("fifth@example.test", "admin")).toMatchObject({ ok: false, error: expect.stringContaining("Free plan") });
    const viewer = await createInvitationAction("viewer@example.test", "viewer");
    if (!viewer.ok) expect(viewer.error).not.toContain("Free plan");
  });

  it("is read-only on Free above the limit, and writable again once it fits", async () => {
    await expire();
    await addEditors(3);
    expect(await billingFor(org)).toMatchObject({ plan: "free", overEditorLimit: true, writable: false });
    await migrator`UPDATE memberships SET role = 'viewer' WHERE org_id = ${org} AND role = 'member'`;
    expect(await billingFor(org)).toMatchObject({ overEditorLimit: false, writable: true });
  });
});
