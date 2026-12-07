import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, asOrg, closeAll, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import { billingFor, recordStripeCustomer, type SubscriptionEvent } from "@/lib/db/billing";
import { reconcileBillingEvent } from "@/lib/db/billing-reconciliation";

let org: number, rival: number;
const active: SubscriptionEvent = { customerId: "cus_reconcile", subscriptionId: "sub_current",
  status: "active", seats: 2, periodEnd: "2030-01-01T00:00:00Z", cancelAtPeriodEnd: false };
beforeEach(async () => {
  await truncateAll();
  const [a] = await app<{ org_id: string }[]>`SELECT * FROM app_signup('Acme', 'acme', 'a@example.test', 'A')`;
  const [b] = await app<{ org_id: string }[]>`SELECT * FROM app_signup('Rival', 'rival', 'b@example.test', 'B')`;
  org = Number(a!.org_id); rival = Number(b!.org_id);
  await recordStripeCustomer(org, active.customerId);
});
afterAll(async () => { await Promise.all([closeAll(), endPool()]); });

describe("subscription reconciliation", () => {
  it("keeps the current cancellation when an old activation arrives later", async () => {
    await reconcileBillingEvent(active.customerId, "evt_active", async () => active);
    const canceled = { ...active, status: "canceled" };
    await reconcileBillingEvent(active.customerId, "evt_cancel", async () => canceled);
    await reconcileBillingEvent(active.customerId, "evt_old_active", async () => canceled);
    expect((await billingFor(org)).state).toBe("canceled");
  });

  it("deduplicates deliveries without fetching Stripe again", async () => {
    const fetch = vi.fn(async () => active);
    expect(await reconcileBillingEvent(active.customerId, "evt_once", fetch)).toBe("applied");
    expect(await reconcileBillingEvent(active.customerId, "evt_once", fetch)).toBe("duplicate");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await asOrg(rival, (tx) => tx`SELECT * FROM billing_events`)).toEqual([]);
  });

  it("allows a retry after an upstream failure", async () => {
    await expect(reconcileBillingEvent(active.customerId, "evt_retry", async () => {
      throw new Error("Stripe unavailable");
    })).rejects.toThrow("Stripe unavailable");
    expect((await billingFor(org)).state).toBe("trialing");
    expect(await reconcileBillingEvent(active.customerId, "evt_retry", async () => active)).toBe("applied");
  });

  it("serializes fetches as well as writes for concurrent events", async () => {
    let release!: () => void;
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const first = reconcileBillingEvent(active.customerId, "evt_first", async () => {
      started(); await gate; return active;
    });
    await entered;
    const second = reconcileBillingEvent(active.customerId, "evt_second", async () => {
      // This read sees the first transaction's commit only if the fetch
      // itself waits for the lock, rather than fetching before acquiring it.
      expect((await billingFor(org)).state).toBe("active");
      return { ...active, status: "canceled" };
    });
    release();
    await Promise.all([first, second]);
    expect((await billingFor(org)).state).toBe("canceled");
  });

  it("does not fetch or write for an unknown customer", async () => {
    const fetch = vi.fn(async () => active);
    expect(await reconcileBillingEvent("cus_unknown", "evt_unknown", fetch)).toBe("unknown");
    expect(fetch).not.toHaveBeenCalled();
  });
});
