import { afterEach, describe, expect, it, vi } from "vitest";
import { Webhook } from "standardwebhooks";
vi.mock("@/lib/db/client", () => ({
  unscoped: { deliveryIdentity: vi.fn(async () => ({ orgId: 1, id: 2 })) },
}));
vi.mock("@/lib/db/delivery-receipts", () => ({
  recordDeliveryReceipt: vi.fn(),
}));
vi.mock("@/lib/db/sequence-replies", () => ({ receiveSequenceReply: vi.fn() }));
import { receiveSequenceReply } from "@/lib/db/sequence-replies";
import { POST } from "@/app/api/webhooks/email/route";
import { recordDeliveryReceipt } from "@/lib/db/delivery-receipts";
const secret = "whsec_" + Buffer.from("a".repeat(32)).toString("base64");
function request(body: string, date = new Date()) {
  const id = "msg_test";
  const signature = new Webhook(secret).sign(id, date, body);
  return new Request("https://crm.example.test/api/webhooks/email", {
    method: "POST",
    body,
    headers: {
      "svix-id": id,
      "svix-timestamp": String(Math.floor(date.getTime() / 1000)),
      "svix-signature": signature,
    },
  });
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
describe("email webhook verification", () => {
  it("accepts authentic callbacks with Svix header names", async () => {
    vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
    const res = await POST(
      request(
        JSON.stringify({
          type: "email.delivered",
          data: { email_id: "provider-id" },
        }),
      ),
    );
    expect(res.status).toBe(204);
    expect(recordDeliveryReceipt).toHaveBeenCalledWith(
      1,
      2,
      "msg_test",
      "email.delivered",
    );
  });
  it("rejects tampered signatures and replayed timestamps", async () => {
    vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
    const req = request("{}");
    req.headers.set("svix-signature", "v1,invalid");
    expect((await POST(req)).status).toBe(400);
    expect(
      (await POST(request("{}", new Date(Date.now() - 600000)))).status,
    ).toBe(400);
    expect(recordDeliveryReceipt).not.toHaveBeenCalled();
  });
});

it("processes signed inbound events and retries transient receiving failures", async () => {
  vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
  const event = {
    type: "email.received",
    created_at: new Date().toISOString(),
    data: {
      email_id: "received",
      from: "buyer@example.test",
      to: ["reply+token@reply.example.test"],
    },
  };
  expect((await POST(request(JSON.stringify(event)))).status).toBe(204);
  expect(receiveSequenceReply).toHaveBeenCalledWith("msg_test", {
    ...event.data,
    created_at: event.created_at,
  });
  vi.mocked(receiveSequenceReply).mockRejectedValueOnce(
    Error("Temporary provider outage"),
  );
  expect((await POST(request(JSON.stringify(event)))).status).toBe(503);
  const tampered = request(JSON.stringify(event));
  tampered.headers.set("svix-signature", "v1,invalid");
  expect((await POST(tampered)).status).toBe(400);
  expect(receiveSequenceReply).toHaveBeenCalledTimes(2);
});
