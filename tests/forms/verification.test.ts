import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { verifyLeadFormChallenge, turnstileConfigured } from "@/lib/turnstile";
vi.mock("@/lib/db/lead-forms", () => ({
  submitLeadForm: vi.fn(async () => ({ ok: true, status: 201 })),
}));
import { submitLeadForm } from "@/lib/db/lead-forms";
import { POST } from "@/app/api/forms/[token]/route";
beforeEach(() => {
  vi.stubEnv("TURNSTILE_SITE_KEY", "test-site");
  vi.stubEnv("TURNSTILE_SECRET", "test-secret");
  vi.stubEnv("TURNSTILE_HOSTNAMES", "crm.example.test");
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("requires success, exact action and approved frontend hostname", async () => {
  for (const value of [
    { success: false, action: "lead_intake", hostname: "crm.example.test" },
    { success: true, action: "login", hostname: "crm.example.test" },
    { success: true, action: "lead_intake", hostname: "evil.example.test" },
  ]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(value)),
    );
    expect(await verifyLeadFormChallenge("token")).toBe(false);
  }
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        success: true,
        action: "lead_intake",
        hostname: "crm.example.test",
      }),
    ),
  );
  expect(await verifyLeadFormChallenge("token")).toBe(true);
  expect(await verifyLeadFormChallenge("")).toBe(false);
});
it("fails closed when configuration or the verification service is unavailable", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw Error("Network");
    }),
  );
  expect(await verifyLeadFormChallenge("token")).toBe(false);
  vi.stubEnv("TURNSTILE_SECRET", "");
  expect(turnstileConfigured()).toBe(false);
  expect(await verifyLeadFormChallenge("token")).toBe(false);
  vi.stubEnv("TURNSTILE_SECRET", "test");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TURNSTILE_HOSTNAMES", "localhost,crm.example.test");
  expect(turnstileConfigured()).toBe(false);
});
it("does not execute the intake write when a challenge is invalid", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ success: false })),
  );
  const response = await POST(
    new Request("https://crm.example.test/api/forms/test", {
      method: "POST",
      body: JSON.stringify({ challenge: "invalid", name: "Buyer" }),
    }),
    { params: Promise.resolve({ token: "a".repeat(64) }) },
  );
  expect(response.status).toBe(403);
  expect(submitLeadForm).not.toHaveBeenCalled();
});
it("bounds the body before verification and persistence", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const response = await POST(
    new Request("https://crm.example.test/api/forms/test", {
      method: "POST",
      body: "x".repeat(17000),
    }),
    { params: Promise.resolve({ token: "a".repeat(64) }) },
  );
  expect(response.status).toBe(413);
  expect(fetch).not.toHaveBeenCalled();
  expect(submitLeadForm).not.toHaveBeenCalled();
});
