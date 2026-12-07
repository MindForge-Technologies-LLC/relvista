import { planGate } from "@/components/billing/upgrade-notice";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { withOrg } from "@/lib/db/client";
import PageHeader from "@/components/_common/page-header";
import CustomerApi from "@/components/settings/customer-api";
export default async function Api() {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "api");
  if (locked) return locked;
  if (!["owner", "admin"].includes(c.org.role))
    return <p className="p-6">Administrative access required.</p>;
  const [data, b] = await Promise.all([
    withOrg(c.org.id, async (tx) => ({
      keys: (
        await tx.query<{
          id: number;
          name: string;
          expires: string;
          scopes: string[];
        }>(
          `SELECT id::float8 AS id,name,scopes,to_char(expires_at,'YYYY-MM-DD') AS expires FROM api_keys WHERE revoked_at IS NULL ORDER BY id DESC`,
        )
      ).rows,
      hooks: (
        await tx.query<{ id: number; url: string; format: string }>(
          "SELECT id::float8 AS id,url,format FROM webhook_endpoints WHERE deleted_at IS NULL ORDER BY id",
        )
      ).rows.map((h) => ({
        id: h.id,
        host: new URL(h.url).hostname,
        format: h.format,
      })),
      failures: (
        await tx.query<{ count: string }>(
          "SELECT count(*) FROM webhook_deliveries WHERE status='failed'",
        )
      ).rows[0].count,
    })),
    billingFor(c.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="API and webhooks"
        description="Manage scoped CRM integrations and subscribe to record changes."
      />
      <CustomerApi {...data} canEdit={b.writable} />
      <p className="text-subtle text-sm">
        Failed webhook deliveries requiring review: {data.failures}
      </p>
      <div className="max-w-2xl space-y-2 text-sm">
        <h3 className="eyebrow-style">CRM records</h3>
        <p>
          Read and create companies, contacts, deals and tasks at
          /api/v1/companies, /api/v1/contacts, /api/v1/deals and /api/v1/tasks.
          Use GET or POST on a collection, and GET, PATCH or DELETE on
          /api/v1/companies/123 (or the corresponding resource). DELETE archives
          the record. PATCH and DELETE require its current revision; every write
          requires an Idempotency-Key. Lists return up to 100 records and a
          nextCursor for the after parameter. Money uses integer value_minor
          cents.
        </p>
        <h3 className="eyebrow-style">Lead intake contract</h3>
        <p>
          POST /api/v1/leads with a Bearer API key and a unique Idempotency-Key
          header. Send JSON fields name, email, companyName, source and notes.
          The name is required. Requests are limited to 60 per minute per key
          and 16 KB.
        </p>
        <p>
          Webhook signatures use HMAC-SHA256 over “timestamp.body”, with
          X-CRM-Timestamp and X-CRM-Signature headers. Verify the signature and
          reject stale timestamps before processing.
        </p>
      </div>
    </section>
  );
}
