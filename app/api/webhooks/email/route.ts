import { receiveSequenceReply } from "@/lib/db/sequence-replies";
import { receiveEmailLog } from "@/lib/db/email-log";
import { Webhook } from "standardwebhooks";
import { unscoped } from "@/lib/db/client";
import { recordDeliveryReceipt } from "@/lib/db/delivery-receipts";
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook unavailable", { status: 503 });
  const reader = request.body?.getReader();
  if (!reader) return new Response("Missing body", { status: 400 });
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 65536) {
      await reader.cancel();
      return new Response("Body too large", { status: 413 });
    }
    chunks.push(value);
  }
  let event: {
    type: string;
    created_at?: string;
    data: {
      email_id: string;
      to?: string[];
      cc?: string[];
      bcc?: string[];
      received_for?: string[];
      from?: string;
      created_at?: string;
    };
  };
  const eventId = request.headers.get("svix-id") ?? "";
  try {
    event = new Webhook(secret).verify(Buffer.concat(chunks).toString("utf8"), {
      "webhook-id": eventId,
      "webhook-timestamp": request.headers.get("svix-timestamp") ?? "",
      "webhook-signature": request.headers.get("svix-signature") ?? "",
    }) as typeof event;
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }
  if (event?.type === "email.received") {
    try {
      await receiveSequenceReply(eventId, {
        ...event.data,
        created_at: event.data.created_at ?? event.created_at,
      });
      // BCC logging: same receiving domain, different address prefix (log+).
      await receiveEmailLog(eventId, event.data);
      return new Response(null, { status: 204 });
    } catch {
      return new Response("Inbound processing unavailable", { status: 503 });
    }
  }
  if (
    !event ||
    !["email.delivered", "email.bounced", "email.complained"].includes(
      event.type,
    )
  )
    return new Response(null, { status: 204 });
  if (typeof event.data?.email_id !== "string")
    return new Response("Invalid event", { status: 400 });
  const identity = await unscoped.deliveryIdentity(event.data.email_id);
  // A callback may beat persistence of the send response. Ask for a retry.
  if (!identity)
    return new Response("Delivery not recorded yet", { status: 503 });
  await recordDeliveryReceipt(identity.orgId, identity.id, eventId, event.type);
  return new Response(null, { status: 204 });
}
