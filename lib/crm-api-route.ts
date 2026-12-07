import "server-only";
import { unscoped } from "@/lib/db/client";
import { hashToken } from "@/lib/db/invitations";
import { crmApiRequest } from "@/lib/db/crm-api";
import { isCrmResource } from "@/lib/crm-api";
export async function crmRoute(
  request: Request,
  params: { resource: string; id?: string },
) {
  if (!isCrmResource(params.resource))
    return Response.json({ error: "Unknown resource." }, { status: 404 });
  const token =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const identity = /^crm_[a-f0-9]{64}$/.test(token)
    ? await unscoped.apiIdentity(await hashToken(token))
    : null;
  if (!identity)
    return Response.json({ error: "Invalid API key." }, { status: 401 });
  const method = request.method as "GET" | "POST" | "PATCH" | "DELETE";
  let input: unknown = {};
  if (method !== "GET") {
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
    try {
      input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return Response.json({ error: "Invalid JSON." }, { status: 400 });
    }
  }
  const result = await crmApiRequest(
    identity,
    params.resource,
    method,
    params.id === undefined ? undefined : Number(params.id),
    input,
    request.headers.get("idempotency-key") ?? "",
    Number(new URL(request.url).searchParams.get("after") ?? 0),
  );
  return Response.json(result, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
      ...(result.status === 429 ? { "Retry-After": "60" } : {}),
    },
  });
}
