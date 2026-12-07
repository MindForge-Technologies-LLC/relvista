import ViewsControl from "@/components/_common/views-control";
import PageHeader from "@/components/_common/page-header";
import UrlFilters from "@/components/_common/url-filters";
import Button from "@/components/_ui/button";
import LeadInbox from "@/components/leads/lead-inbox";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { listMembers } from "@/lib/db/org";
import { listLeads } from "@/lib/db/leads";
import { withOrg } from "@/lib/db/client";
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  const c = await requireContext();
  if (!c) return null;
  const p = await searchParams;
  const page = Math.max(1, Math.min(100000, Number(p.page) || 1));
  const status = ["new", "qualified", "disqualified", "converted"].includes(
    p.status ?? "",
  )
    ? p.status!
    : "all";
  const [leads, members, billing, stages] = await Promise.all([
    listLeads(c.org.id, p.q ?? "", status, page),
    listMembers(c.org.id),
    billingFor(c.org.id),
    withOrg(
      c.org.id,
      async (tx) =>
        (
          await tx.query<{ id: number; name: string }>(
            "SELECT s.id::float8 AS id,p.name||' / '||s.name AS name FROM pipeline_stages s JOIN pipelines p ON p.id=s.pipeline_id WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL AND s.outcome='open' ORDER BY p.position,s.position",
          )
        ).rows,
    ),
  ]);
  const href = (n: number) =>
    `/leads?${new URLSearchParams({ q: p.q ?? "", status, page: String(n) })}`;
  return (
    <section className="min-h-0 flex-1 space-y-5 overflow-auto p-6">
      <PageHeader
        title="Lead inbox"
        description="Qualify enquiries, assign owners and convert them into opportunities."
      />
      <div className="mb-3">
        <ViewsControl path="/leads" allLabel="All leads" />
      </div>
      <UrlFilters
        resultLabel={`${leads[0]?.total ?? 0} leads`}
        search={{
          value: p.q ?? "",
          label: "Search leads",
          placeholder: "Search people and accounts",
        }}
        filters={[
          {
            name: "status",
            label: "Qualification",
            value: status,
            defaultValue: "all",
            options: [
              "all",
              "new",
              "qualified",
              "disqualified",
              "converted",
            ].map((v) => ({
              value: v,
              // The values are the database's; a person reads "All", not "all".
              label:
                v === "all" ? "All leads" : v[0]!.toUpperCase() + v.slice(1),
            })),
          },
        ]}
      />
      <LeadInbox
        leads={leads}
        members={members}
        stages={stages}
        canEdit={billing.writable && c.org.role !== "viewer"}
      />
      <div className="flex gap-3">
        {page > 1 && (
          <Button href={href(page - 1)} variant="secondary" size="sm">
            Previous
          </Button>
        )}
        {(leads[0]?.total ?? 0) > page * 100 && (
          <Button href={href(page + 1)} variant="secondary" size="sm">
            Next
          </Button>
        )}
      </div>
    </section>
  );
}
