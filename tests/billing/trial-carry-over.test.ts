import { expect, it } from "vitest";
import { trialCarryOver } from "@/lib/pricing";

/**
 * Subscribing during the trial keeps the rest of it. Stripe refuses a
 * `trial_end` under 48 hours away, so inside that window billing starts at
 * once instead of failing the checkout.
 */
const NOW = Date.parse("2026-11-17T12:00:00Z");

it("carries the remaining trial into the subscription", () => {
  expect(trialCarryOver("2026-11-28T12:00:00Z", NOW)).toBe(
    Date.parse("2026-11-28T12:00:00Z") / 1000,
  );
});

it("bills immediately when less than 48 hours of trial are left", () => {
  expect(trialCarryOver("2026-11-19T11:59:59Z", NOW)).toBeNull();
  expect(trialCarryOver("2026-11-19T12:00:00Z", NOW)).not.toBeNull();
});

it("bills immediately once the trial has ended, or for a bad date", () => {
  expect(trialCarryOver("2026-11-01T00:00:00Z", NOW)).toBeNull();
  expect(trialCarryOver("not a date", NOW)).toBeNull();
});
