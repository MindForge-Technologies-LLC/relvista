import ViewsControl from "@/components/_common/views-control";
import SampleDataControl from "@/components/_common/sample-data-control";
import { sampleDataState } from "@/lib/db/sample-data";
import Button from "@/components/_ui/button";
import { COMPANIES_PAGE, filtersToQuery } from "@/lib/companies";
import { billingFor } from "@/lib/db/billing";
import Companies from "@/components/companies/companies";
import HydrateCompanies from "@/components/companies/hydrate";
import { requireContext } from "@/lib/auth/context";
import { ANY_STAGE, parseFilters, UNASSIGNED_OWNER } from "@/lib/companies";
import type { CompanyFilters } from "@/lib/companies";
import { listCompanies, type CompanyQuery } from "@/lib/db/companies";
import { listMembers, listOpenStages } from "@/lib/db/org";
import { companyRowToView } from "@/lib/db/to-view";

/**
 * Companies.
 *
 * A server component: the rows are read before anything is sent, so there is
 * no loading state and no window in which somebody sees the shell of a
 * pipeline they cannot access. The layout above has already established that
 * there is a signed-in user with an organisation.
 *
 * ## The filters come from the URL
 *
 * Which is what makes this page the thing that applies them. They used to be
 * client state, so this query ran unfiltered, sent its first 500 rows by
 * pipeline value, and the browser filtered those — correct only for a
 * workspace small enough that 500 is everything. Reading them here means
 * Postgres answers the question, and the address bar holds the answer's
 * question, so a filtered table can be bookmarked, shared and reached with
 * the back button.
 */

/**
 * The UI's filters to the query's.
 *
 * The three sentinel values the menus use — "all owners", "any stage", "any
 * time" — all mean the same thing to the query: no predicate. They become
 * nulls here rather than in SQL, because `activityWindow: 0` reaching
 * `make_interval` would be a real filter matching almost nothing.
 */
function toQuery(filters: CompanyFilters): CompanyQuery {
  const ownerIsId = /^\d+$/.test(filters.owner);

  return {
    ownerId: ownerIsId ? Number(filters.owner) : null,
    unassignedOwner: filters.owner === UNASSIGNED_OWNER,
    stage: filters.stage === ANY_STAGE ? null : filters.stage,
    activityWindow: filters.activityWindow > 0 ? filters.activityWindow : null,
    // The table's "Last Interaction" is the activity column underneath it.
    sortBy:
      filters.sortBy === "lastInteraction" ? "lastActivity" : filters.sortBy,
  };
}

export default async function CompaniesPage(props: PageProps<"/companies">) {
  const context = await requireContext();
  if (!context) return null;
  const billing = await billingFor(context.org.id);

  const params = await props.searchParams;
  const filters = parseFilters(params);
  const pageNumber = Math.max(
    1,
    Math.min(20000, Math.floor(Number(params.page) || 1)),
  );
  const pageHref = (n: number) =>
    `/companies?${filtersToQuery(filters)}&page=${n}`;

  // Independent queries against the same organisation, so they run together
  // rather than one after another.
  const [page, members, stages, sample] = await Promise.all([
    listCompanies(context.org.id, {
      ...toQuery(filters),
      offset: (pageNumber - 1) * COMPANIES_PAGE,
    }),
    listMembers(context.org.id),
    listOpenStages(context.org.id),
    sampleDataState(context.org.id),
  ]);

  return (
    <>
      <HydrateCompanies
        companies={page.rows.map(companyRowToView)}
        openId={typeof params.company === "string" ? params.company : undefined}
      />
      {(sample.present || sample.empty) && (
        <div className="shrink-0 px-4 pt-3">
          <SampleDataControl
            present={sample.present}
            empty={sample.empty}
            canManage={["owner", "admin"].includes(context.org.role)}
          />
        </div>
      )}
      {/*
        Decided on the server from the membership role. The detail panel
        hides the task controls when this is false, and every task action
        checks the same thing again — a hidden control is not a permission.
      */}
      <div className="shrink-0 px-4 pt-3">
        <ViewsControl path="/companies" allLabel="All companies" />
      </div>
      <Companies
        filters={filters}
        matched={page.matched}
        summary={page.summary}
        members={members}
        stages={stages}
        canEdit={billing.writable && context.org.role !== "viewer"}
      />
      <nav
        aria-label="Account pages"
        className="flex shrink-0 items-center gap-3 px-4 py-2"
      >
        {pageNumber > 1 && (
          <Button href={pageHref(pageNumber - 1)} variant="secondary" size="sm">
            Previous accounts
          </Button>
        )}
        <span className="text-subtle text-xs">Page {pageNumber}</span>
        {page.matched > pageNumber * COMPANIES_PAGE && (
          <Button href={pageHref(pageNumber + 1)} variant="secondary" size="sm">
            Next accounts
          </Button>
        )}
      </nav>
    </>
  );
}
