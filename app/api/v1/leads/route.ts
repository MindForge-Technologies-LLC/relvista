import { unscoped } from "@/lib/db/client";
import { hashToken } from "@/lib/db/invitations";
import { billingWriteError, featureError } from "@/lib/db/billing";
import { intakeLead } from "@/lib/db/customer-api";
export async function POST(request: Request) {
  const token =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!/^crm_[a-f0-9]{64}$/.test(token))
    return Response.json({ error: "Invalid API key." }, { status: 401 });
  const identity = await unscoped.apiIdentity(await hashToken(token));
  if (!identity)
    return Response.json({ error: "Invalid API key." }, { status: 401 });
  if (await billingWriteError(identity.orgId))
    return Response.json({ error: "Workspace is read-only." }, { status: 403 });
  const planError = await featureError(identity.orgId, "api");
  if (planError) return Response.json({ error: planError }, { status: 403 });
  const reader = request.body?.getReader();
  if (!reader)
    return Response.json({ error: "Missing body." }, { status: 400 });
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      return Response.json({ error: "Body exceeds 16 KB." }, { status: 413 });
    }
    chunks.push(value);
  }
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const result = await intakeLead(
    identity,
    request.headers.get("idempotency-key") ?? "",
    input,
  );
  return Response.json(result, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
      ...(result.status === 429 ? { "Retry-After": "60" } : {}),
    },
  });
}
