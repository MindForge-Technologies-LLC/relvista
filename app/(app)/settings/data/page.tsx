import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { billingFor } from "@/lib/db/billing";
import { conversationOptions } from "@/lib/db/conversations";
import PageHeader from "@/components/_common/page-header";
import Button from "@/components/_ui/button";
import DataOperations from "@/components/settings/data-operations";
export default async function Data() {
  const c = await requireContext();
  if (!c) return null;
  if (!["owner", "admin"].includes(c.org.role))
    return (
      <p className="p-6 text-sm">
        Workspace data management is available to owners and admins.
      </p>
    );
  const [options, b, pending] = await Promise.all([
    conversationOptions(c.org.id),
    billingFor(c.org.id),
    withOrg(
      c.org.id,
      async (tx) =>
        !!(
          await tx.query(
            "SELECT id FROM closure_requests WHERE status='requested'",
          )
        ).rowCount,
    ),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Data and privacy"
        description="Download complete CRM records, merge duplicates and request workspace closure."
      />
      <div className="flex gap-3">
        <Button href="/api/exports/workspace" variant="primary" size="sm">
          Export workspace JSON
        </Button>
        <Button href="/api/exports/deals" variant="secondary" size="sm">
          Export deals CSV
        </Button>
      </div>
      <DataOperations
        companies={options.companies}
        contacts={options.contacts}
        workspace={c.org.name}
        owner={c.org.role === "owner"}
        pendingClosure={pending}
        canEdit={b.writable}
      />
    </section>
  );
}
