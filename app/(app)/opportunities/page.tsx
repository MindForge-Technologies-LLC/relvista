import ViewsControl from "@/components/_common/views-control";
import { requireContext } from "@/lib/auth/context";
import { opportunityList } from "@/lib/db/opportunities";
import PageHeader from "@/components/_common/page-header";
import OpportunityTable from "@/components/deals/opportunity-table";
import UrlFilters from "@/components/_common/url-filters";
import Button from "@/components/_ui/button";
import EmptyState from "@/components/_common/empty-state";
export default async function Opportunities({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; archived?: string; page?: string }>;
}) {
  const c = await requireContext();
  if (!c) return null;
  const p = await searchParams;
  const page = Math.max(1, Math.floor(Number(p.page) || 1));
  const stage = /^\d+$/.test(p.stage ?? "") ? Number(p.stage) : null;
  const rows = await opportunityList(
    c.org.id,
    stage,
    p.archived === "true",
    page,
  );
  const href = (n: number) =>
    `/opportunities?${new URLSearchParams({ stage: p.stage ?? "", archived: p.archived ?? "false", page: String(n) })}`;
  return (
    <section className="min-h-0 flex-1 space-y-5 overflow-auto p-6">
      <PageHeader
        title="All opportunities"
        description="Every deal remains accessible beyond the board’s 50 cards per column."
      />
      <div className="flex gap-3">
        <Button href="/deals" variant="secondary" size="sm">
          Board
        </Button>
        <Button href="/api/exports/deals" variant="secondary" size="sm">
          Export deals
        </Button>
      </div>
      <div className="mb-3">
        <ViewsControl path="/opportunities" allLabel="All opportunities" />
      </div>
      <UrlFilters
        resultLabel={`${rows[0]?.total ?? 0} deals`}
        filters={[
          {
            name: "archived",
            label: "Visibility",
            value: p.archived ?? "false",
            defaultValue: "false",
            options: [
              { value: "false", label: "Active" },
              { value: "true", label: "Archived" },
            ],
          },
        ]}
      />
      <OpportunityTable
        rows={rows}
        empty={
          p.archived === "true" ? (
            <EmptyState title="Nothing archived">
              Archived deals are listed here so they can be restored. Nothing
              has been archived in this workspace.
            </EmptyState>
          ) : (
            <EmptyState
              title="No opportunities yet"
              actions={[
                { label: "Open the deals board", href: "/deals" },
                { label: "Add an account first", href: "/companies" },
              ]}
            >
              A deal belongs to an account and sits in a pipeline stage. Create
              one from the board, or import a CSV there — stage and owner names
              are matched for you and every row is previewed first.
            </EmptyState>
          )
        }
      />
      <div className="flex gap-3">
        {page > 1 && (
          <Button href={href(page - 1)} variant="secondary" size="sm">
            Previous
          </Button>
        )}
        {(rows[0]?.total ?? 0) > page * 100 && (
          <Button href={href(page + 1)} variant="secondary" size="sm">
            Next
          </Button>
        )}
      </div>
    </section>
  );
}
