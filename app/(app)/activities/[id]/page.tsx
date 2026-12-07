import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import PageHeader from "@/components/_common/page-header";
import Button from "@/components/_ui/button";
export default async function Activity({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const c = await requireContext();
  if (!c) return null;
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const row = await withOrg(
    c.org.id,
    async (tx) =>
      (
        await tx.query<{
          kind: string;
          subject: string | null;
          body: string | null;
          occurred_at: Date;
          deal_id: string | null;
          contact_id: string | null;
          name: string | null;
        }>(
          "SELECT a.*,u.name FROM activities a LEFT JOIN users u ON u.id=a.user_id WHERE a.id=$1",
          [id],
        )
      ).rows[0],
  );
  if (!row) notFound();
  return (
    <section className="min-h-0 flex-1 space-y-5 overflow-auto p-6">
      <PageHeader
        title={row.subject ?? row.kind}
        description={`${row.kind} · ${row.name ?? "System"} · ${row.occurred_at.toISOString()}`}
      />
      <p className="text-sm whitespace-pre-wrap">{row.body}</p>
      <div className="flex gap-3">
        {row.deal_id && (
          <Button href={`/deals/${row.deal_id}`} variant="secondary" size="sm">
            Deal
          </Button>
        )}
        {row.contact_id && (
          <Button
            href={`/contacts/${row.contact_id}`}
            variant="secondary"
            size="sm"
          >
            Contact
          </Button>
        )}
        <Button href="/activities/new" variant="secondary" size="sm">
          Add follow-up
        </Button>
      </div>
    </section>
  );
}
