import { unscoped, withOrg } from "@/lib/db/client";
import { hashToken } from "@/lib/db/invitations";
import { authorizeCrmApi } from "@/lib/db/crm-api";
import { RecordError } from "@/lib/db/crm-records";
import { listCustomFieldDefinitions } from "@/lib/db/custom-fields";

/**
 * GET /api/v1/fields — the workspace's custom field definitions.
 *
 * Records carry `custom_fields` keyed by field id; this is how an integration
 * learns what each id means, its type and, for a choice field, the allowed
 * values. A static segment, so it takes precedence over `/api/v1/[resource]`.
 */
export async function GET(request: Request) {
  const token =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const identity = /^crm_[a-f0-9]{64}$/.test(token)
    ? await unscoped.apiIdentity(await hashToken(token))
    : null;
  if (!identity)
    return Response.json({ error: "Invalid API key." }, { status: 401 });
  const result = await withOrg(
    identity.orgId,
    async (tx) => {
      try {
        await authorizeCrmApi(tx, identity, "crm:read");
        return { status: 200, data: await listCustomFieldDefinitions(tx) };
      } catch (error) {
        if (error instanceof RecordError)
          return { status: error.status, error: error.message };
        throw error;
      }
    },
    identity.userId,
  );
  return Response.json(result, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
      ...(result.status === 429 ? { "Retry-After": "60" } : {}),
    },
  });
}
