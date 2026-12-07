import { planGate } from "@/components/billing/upgrade-notice";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { withOrg } from "@/lib/db/client";
import PageHeader from "@/components/_common/page-header";
import FieldDesigner from "@/components/settings/field-designer";
export default async function Fields() {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "customFields");
  if (locked) return locked;
  const [rows, b] = await Promise.all([
    withOrg(
      c.org.id,
      async (tx) =>
        (
          await tx.query<{
            id: string;
            name: string;
            entity_type: string;
            kind: string;
          }>(
            "SELECT id,name,entity_type,kind FROM custom_fields WHERE deleted_at IS NULL ORDER BY id",
          )
        ).rows,
    ),
    billingFor(c.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Custom fields"
        description="Add typed fields to accounts, contacts and deals. Field types remain fixed to preserve existing values."
      />
      {["owner", "admin"].includes(c.org.role) && b.writable && (
        <FieldDesigner />
      )}
      {rows.map((r) => (
        <p key={r.id} className="text-sm">
          {r.name} · {r.entity_type} · {r.kind}
        </p>
      ))}
    </section>
  );
}
