import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll } from "./harness";
import { endPool } from "@/lib/db/client";
import {
  TRIAL_DAYS,
  applySubscriptionEvent,
  billingFor,
  recordStripeCustomer,
  seatCount,
  subscriptionState,
} from "@/lib/db/billing";

/**
 * Entitlement.
 *
 * Two things are worth defending here. The first is that the trial is
 * derived from when the organisation was created rather than stored, so
 * nothing can be inconsistent with it. The second is the direction of
 * truth: this table is a cache of Stripe's decision, and a webhook can only
 * ever change the organisation that already holds that customer id.
 */

let acme: number;

let rival: number;

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);


  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  rival = Number(r!.org_id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

/** Moves an organisation's birthday, which is what the trial is measured from. */
async function createdDaysAgo(orgId: number, days: number) {
  await migrator`
    UPDATE organisations SET created_at = now() - make_interval(days => ${days})
     WHERE id = ${orgId}`;
}

describe("the trial", () => {
  it("runs for fourteen days from the day the workspace was made", async () => {
    const billing = await billingFor(acme);
    expect(billing.state).toBe("trialing");
    expect(billing.trialDaysLeft).toBe(TRIAL_DAYS);
    expect(billing.writable).toBe(true);
    // Nothing was written to start it.
    expect(billing.stripeCustomerId).toBeNull();
  });

  it("counts down", async () => {
    await createdDaysAgo(acme, 10);
    expect((await billingFor(acme)).trialDaysLeft).toBe(4);
  });

  it("preserves the trial when checkout is opened but never completed", async () => {
    await recordStripeCustomer(acme, "cus_abandoned");
    expect(await billingFor(acme)).toMatchObject({ state: "trialing", writable: true, trialDaysLeft: 14 });
    await createdDaysAgo(acme, 15);
    expect(await billingFor(acme)).toMatchObject({ state: "trial-expired", plan: "free", writable: true });
  });

  it("does not overwrite the customer chosen by another checkout", async () => {
    expect(await recordStripeCustomer(acme, "cus_first")).toBe("cus_first");
    expect(await recordStripeCustomer(acme, "cus_second")).toBe("cus_first");
  });

  it("still reads as a day left while the last day is running", async () => {
    // Ceiling, not floor: at 13.5 days in there is genuinely half a day of
    // trial left, and "0 days left" on a trial that still works is a lie
    // in the direction that loses a customer.
    await createdDaysAgo(acme, 13);
    const billing = await billingFor(acme);
    expect(billing.trialDaysLeft).toBe(1);
    expect(billing.writable).toBe(true);
  });

  it("expires onto Free, which writes within its editor limit", async () => {
    await createdDaysAgo(acme, TRIAL_DAYS + 1);
    const billing = await billingFor(acme);
    expect(billing.state).toBe("trial-expired");
    expect(billing.plan).toBe("free");
    expect(billing.trialDaysLeft).toBeNull();
    expect(billing.editorLimit).toBe(3);
    expect(billing.writable).toBe(true);
  });

  it("runs the trial on Premium", async () => {
    expect(await billingFor(acme)).toMatchObject({ state: "trialing", plan: "premium", editorLimit: null });
  });
});

describe("Stripe's vocabulary", () => {
  it("maps the statuses this product acts on", () => {
    expect(subscriptionState("active", 0)).toBe("active");
    // A Stripe-side trial is still a paying relationship from our side.
    expect(subscriptionState("trialing", 0)).toBe("active");
    expect(subscriptionState("past_due", 0)).toBe("past-due");
    expect(subscriptionState("unpaid", 0)).toBe("past-due");
    expect(subscriptionState("canceled", 0)).toBe("canceled");
  });

  it("treats a status it has never seen as the unsafe one", () => {
    // Stripe adds statuses. Guessing that an unknown one means "fine" is
    // how a cancelled account keeps writing.
    expect(subscriptionState("something_new", 99)).toBe("canceled");
  });

  it("keeps a past-due account writable on purpose", async () => {
    await recordStripeCustomer(acme, "cus_acme");
    await applySubscriptionEvent({
      customerId: "cus_acme", subscriptionId: "sub_1", status: "past_due",
      seats: 3, periodEnd: null, cancelAtPeriodEnd: false,
    });

    const billing = await billingFor(acme);
    expect(billing.state).toBe("past-due");
    // An expired card is an admin problem. Locking a sales team out of
    // their own pipeline over one loses the customer rather than
    // collecting the money; Stripe's dunning does the chasing.
    expect(billing.writable).toBe(true);
  });
});

describe("seats", () => {
  it("counts live memberships, not rows", async () => {
    expect(await seatCount(acme)).toBe(1);

    const [u] = await migrator<{ id: string }[]>`
      INSERT INTO users (email, name) VALUES ('second@acme.test', 'Second') RETURNING id`;
    await migrator`
      INSERT INTO memberships (org_id, user_id, role)
      VALUES (${acme}, ${Number(u!.id)}, 'member')`;
    expect(await seatCount(acme)).toBe(2);

    await migrator`
      UPDATE memberships SET deleted_at = now() WHERE user_id = ${Number(u!.id)}`;
    // Somebody removed is not a seat, even though the row is still there.
    expect(await seatCount(acme)).toBe(1);
  });

  it("shows what Stripe was told beside what is true", async () => {
    await recordStripeCustomer(acme, "cus_acme");
    await applySubscriptionEvent({
      customerId: "cus_acme", subscriptionId: "sub_1", status: "active",
      seats: 5, periodEnd: null, cancelAtPeriodEnd: false,
    });

    const billing = await billingFor(acme);
    // The difference is the drift this column exists to make visible.
    expect(billing.seats).toBe(1);
    expect(billing.reportedSeats).toBe(5);
  });
});

describe("applying a webhook", () => {
  it("updates the organisation holding that customer, and says which", async () => {
    await recordStripeCustomer(acme, "cus_acme");

    const orgId = await applySubscriptionEvent({
      customerId: "cus_acme",
      subscriptionId: "sub_1",
      status: "active",
      seats: 4,
      periodEnd: "2027-01-01T00:00:00Z",
      cancelAtPeriodEnd: true,
    });

    expect(orgId).toBe(acme);
    const billing = await billingFor(acme);
    expect(billing.state).toBe("active");
    expect(billing.cancelAtPeriodEnd).toBe(true);
    expect(billing.currentPeriodEnd).toBe("2027-01-01T00:00:00.000Z");
  });

  it("does nothing, and says so, for a customer that is not ours", async () => {
    // Answering "nothing to do" rather than raising is what stops Stripe
    // retrying an event we will never recognise.
    expect(
      await applySubscriptionEvent({
        customerId: "cus_stranger", subscriptionId: "sub_x", status: "active",
        seats: 1, periodEnd: null, cancelAtPeriodEnd: false,
      }),
    ).toBeNull();
  });

  it("cannot move a subscription to another organisation", async () => {
    await recordStripeCustomer(acme, "cus_acme");
    await recordStripeCustomer(rival, "cus_rival");

    await applySubscriptionEvent({
      customerId: "cus_acme", subscriptionId: "sub_1", status: "active",
      seats: 9, periodEnd: null, cancelAtPeriodEnd: false,
    });

    expect((await billingFor(acme)).state).toBe("active");
    // Rival is untouched: the function keys on the customer id and can only
    // update the row already carrying it.
    const theirs = await billingFor(rival);
    expect(theirs.state).toBe("trialing");
    expect(theirs.reportedSeats).toBe(0);
  });

  it("does not let one organisation read another's billing", async () => {
    await recordStripeCustomer(acme, "cus_acme");

    const rows = await asOrg(rival, (tx) => tx<{ id: string }[]>`
      SELECT id FROM subscriptions`);
    expect(rows).toEqual([]);
  });
});
