import PageHeader from "@/components/_common/page-header";
import PipelineEditor from "@/components/settings/pipeline-editor";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { pipelineSettings } from "@/lib/db/pipeline-settings";
export default async function Pipelines() {
  const c = await requireContext();
  if (!c) return null;
  const [rows, b] = await Promise.all([
    pipelineSettings(c.org.id),
    billingFor(c.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Pipelines and stages"
        description="Create pipelines from the sidebar. Configure their stages, ordering and defaults here."
      />
      {rows.map((p) => (
        <PipelineEditor
          key={`${p.id}-${p.revision}`}
          pipeline={p}
          canEdit={b.writable && ["owner", "admin"].includes(c.org.role)}
        />
      ))}
    </section>
  );
}
