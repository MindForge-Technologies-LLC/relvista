import { writeContext } from "@/lib/auth/write-context";
import { withOrg } from "@/lib/db/client";
import { bulkRecordOptions } from "@/lib/db/bulk-records";
import { listMembers } from "@/lib/db/org";
import PageHeader from "@/components/_common/page-header";
import BulkEditor from "@/components/settings/bulk-editor";
export default async function BulkPage() {
  const g = await writeContext();
  if (!g.ok)
    return (
      <section className="p-6">
        <p>{g.error}</p>
      </section>
    );
  const org = g.context.org.id;
  const [initial, members, options] = await Promise.all([
    bulkRecordOptions(org, "companies"),
    listMembers(org),
    withOrg(org, async (tx) => ({
      companies: (
        await tx.query<{ id: number; name: string }>(
          "SELECT id::float8 AS id,name FROM companies WHERE deleted_at IS NULL ORDER BY name LIMIT 500",
        )
      ).rows,
      stages: (
        await tx.query<{ id: number; name: string }>(
          "SELECT s.id::float8 AS id,p.name||' · '||s.name AS name FROM pipeline_stages s JOIN pipelines p ON p.id=s.pipeline_id WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.name,s.position",
        )
      ).rows,
    })),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Bulk editing"
        description="Apply one change to selected accounts, contacts, deals or tasks."
      />
      <BulkEditor
        initial={initial}
        members={members.filter((m) => m.role !== "viewer")}
        {...options}
      />
    </section>
  );
}
