import FavoriteButton from "@/components/_common/favorite-button";
import { isFavorite } from "@/lib/db/saved-views";
import CustomFields from "@/components/_common/custom-fields";
import Attachments from "@/components/_common/attachments";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { opportunityDetail } from "@/lib/db/opportunities";
import { workOptions } from "@/lib/db/work-management";
import { dealDetail } from "@/lib/db/deals";
import PageHeader from "@/components/_common/page-header";
import Button from "@/components/_ui/button";
import DealLifecycle from "@/components/deals/deal-lifecycle";
export default async function DealPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const c = await requireContext();
  if (!c) return null;
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [deal, options, b, detail, starred] = await Promise.all([
    opportunityDetail(c.org.id, Number(id)),
    workOptions(c.org.id),
    billingFor(c.org.id),
    dealDetail(c.org.id, Number(id)),
    isFavorite(c.org.id, c.user.id, "deal", Number(id)),
  ]);
  if (!deal) notFound();
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader
          title={deal.name}
          description={`${deal.outcome}${deal.archived ? " · archived" : ""}`}
        />
        <nav className="flex flex-wrap gap-3">
          <FavoriteButton kind="deal" id={deal.id} on={starred} label={deal.name} />
          <Button
            size="sm"
            variant="secondary"
            href={`/pipelines/${deal.pipelineId}?deal=${deal.id}`}
          >
            Edit in pipeline
          </Button>
          <Button
            size="sm"
            variant="primary"
            href={`/tasks/new?deal=${deal.id}`}
          >
            Create next action
          </Button>
          <Button
            size="sm"
            variant="secondary"
            href={`/activities/new?deal=${deal.id}`}
          >
            Log conversation
          </Button>
        </nav>
        <h3 className="eyebrow-style">Next actions and commitments</h3>
        {deal.tasks.map((t) => (
          <div
            key={t.id}
            className="border-border flex items-center justify-between gap-4 border-b py-3"
          >
            <div className="text-sm">
              {t.title}
              <p className="text-subtle">
                {t.assignee ?? "Unassigned"} · {t.due ?? "No date"} · {t.status}
              </p>
            </div>
            <Button href={`/tasks/${t.id}`} size="sm" variant="subtle">
              Open
            </Button>
          </div>
        ))}
        {!deal.tasks.length && (
          <p className="text-subtle text-sm">No next action assigned yet.</p>
        )}
        <CustomFields
          key={`fields-${deal.id}`}
          entity="deals"
          record={deal.id}
          canEdit={b.writable && c.org.role !== "viewer"}
        />
        <div className="max-w-md">
          <h3 className="mb-1 font-medium">Files</h3>
          <Attachments
            kind="deal"
            id={deal.id}
            canEdit={b.writable && c.org.role !== "viewer"}
          />
        </div>
        <DealLifecycle
          key={deal.revision}
          deal={deal}
          teams={options.teams}
          canEdit={b.writable && c.org.role !== "viewer"}
        />
        <h3 className="eyebrow-style">Recent history</h3>
        {detail?.history.map((h) => (
          <p key={h.id} className="text-sm">
            {h.subject}{" "}
            <span className="text-subtle">
              · {h.userName ?? "System"} ·{" "}
              {new Date(h.occurredAt).toLocaleDateString("en-US")}
            </span>
          </p>
        ))}
      </div>
    </section>
  );
}
