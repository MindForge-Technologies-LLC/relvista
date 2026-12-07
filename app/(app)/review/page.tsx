import EmptyState from "@/components/_common/empty-state";
import { requireContext } from "@/lib/auth/context";
import { opportunityList, reviewSummary } from "@/lib/db/opportunities";
import { withOrg } from "@/lib/db/client";
import { workOptions } from "@/lib/db/work-management";
import { upcomingRenewals } from "@/lib/db/renewals";
import { sampleDataState } from "@/lib/db/sample-data";
import SampleDataControl from "@/components/_common/sample-data-control";
import { minorToDisplay } from "@/lib/money";
import PageHeader from "@/components/_common/page-header";
import { Figures } from "@/components/reports/report-shell";
import OpportunityTable from "@/components/deals/opportunity-table";
import Button from "@/components/_ui/button";
import CheckIcon from "@/public/assets/images/companies/table/check-square.svg";
export default async function Review({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const c = await requireContext();
  if (!c) return null;
  const p = await searchParams;
  const page = Math.max(1, Math.floor(Number(p.page) || 1));
  const [rows, options, summary, renewals, sample, activation] =
    await Promise.all([
    opportunityList(c.org.id, null, false, page, true),
    workOptions(c.org.id),
    reviewSummary(c.org.id),
    upcomingRenewals(c.org.id),
    sampleDataState(c.org.id),
    withOrg(
      c.org.id,
      async (tx) =>
        (
          await tx.query<{
            accounts: boolean;
            people: boolean;
            deals: boolean;
            teammates: boolean;
            actions: boolean;
          }>(
            `SELECT EXISTS(SELECT 1 FROM companies WHERE deleted_at IS NULL) AS accounts,EXISTS(SELECT 1 FROM contacts WHERE deleted_at IS NULL) AS people,EXISTS(SELECT 1 FROM deals WHERE deleted_at IS NULL) AS deals,(SELECT count(*)>1 FROM memberships WHERE deleted_at IS NULL) AS teammates,EXISTS(SELECT 1 FROM tasks WHERE deal_id IS NOT NULL AND assignee_id IS NOT NULL AND due_on IS NOT NULL AND deleted_at IS NULL) AS actions`,
          )
        ).rows[0],
    ),
  ]);
  const steps = [
    {
      label: "Create or import accounts",
      done: activation.accounts,
      href: "/companies",
    },
    {
      label: "Add customer contacts",
      done: activation.people,
      href: "/contacts",
    },
    {
      label: "Create your first opportunity",
      done: activation.deals,
      href: "/deals",
    },
    { label: "Invite a teammate", done: activation.teammates, href: "/invite" },
    {
      label: "Assign a dated next action",
      done: activation.actions,
      href: "/tasks/new",
    },
  ];
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Weekly sales review"
        description="Review missing close dates and slipping opportunities. Make every next step an owned, dated commitment."
      />
      <SampleDataControl
        present={sample.present}
        empty={sample.empty}
        canManage={["owner", "admin"].includes(c.org.role)}
      />
      {steps.some((s) => !s.done) && (
        <div className="border-border space-y-3 rounded-xl border p-5">
          <h3 className="text-sm font-medium">
            Get your workspace ready · {steps.filter((s) => s.done).length}/5
          </h3>
          <div className="flex flex-wrap gap-3">
            {steps.map((s) => (
              <Button
                key={s.href}
                size="sm"
                variant={s.done ? "subtle" : "secondary"}
                href={s.href}
              >
                {s.done && <CheckIcon aria-hidden className="size-3" />}
                {s.label}
              </Button>
            ))}
          </div>
        </div>
      )}
      {/*
        The meeting opens here. A table answers "what about this deal?"; a
        review starts one question earlier — how much of the pipeline is in a
        state somebody should be asked about, and did last week's commitments
        happen. The categories overlap on purpose (an undated deal with no
        next action is wrong twice), so they are not a breakdown of the total
        and the caption says so rather than letting anyone add them up.
      */}
      {summary.open > 0 && (
        <div className="space-y-3">
          <Figures
            figures={[
              { value: String(summary.open), label: "Open deals" },
              {
                value: String(summary.overdueClose),
                label: "Past their close date",
              },
              { value: String(summary.noCloseDate), label: "No close date" },
              {
                value: String(summary.slipped),
                label: "Postponed at least once",
              },
            ]}
          />
          <Figures
            figures={[
              {
                value: String(summary.noNextAction),
                label: "No next action",
              },
              {
                value: String(summary.overdueAction),
                label: "Next action overdue",
              },
              {
                value: `${summary.actionsCompleted}`,
                label:
                  summary.actionsDue > 0
                    ? `Next actions done in 7 days · ${summary.actionsDue} fell due`
                    : "Next actions done in 7 days",
              },
              {
                value: String(summary.stageMoves),
                label: "Deals that moved stage in 7 days",
              },
            ]}
          />
          <p className="text-subtle text-[12px]">
            A deal can be counted under more than one heading, so these do not
            add up to the total. All of them are worked out from the deals and
            tasks below when the page loads.
          </p>
        </div>
      )}
      <nav className="flex flex-wrap gap-3">
        <Button href="/forecast" size="sm" variant="secondary">
          Forecast and target
        </Button>
        <Button href="/reports/at-risk" size="sm" variant="secondary">
          Risk report
        </Button>
        <Button href="/reports/slipping" size="sm" variant="secondary">
          Slippage history
        </Button>
        <Button href="/tasks?overdue=true" size="sm" variant="secondary">
          Overdue commitments
        </Button>
        <Button href="/sprints" size="sm" variant="secondary">
          Plan team cycles
        </Button>
      </nav>
      <OpportunityTable
        rows={rows}
        empty={
          <EmptyState
            title="No open opportunities to review"
            actions={[{ label: "Open the deals board", href: "/deals" }]}
          >
            The review lists every open deal with its close date, how often
            that date has moved, and who owns the next step. It fills in as
            soon as there is a deal in an open stage.
          </EmptyState>
        }
      />
      <div className="flex gap-3">
        {page > 1 && (
          <Button
            href={`/review?page=${page - 1}`}
            size="sm"
            variant="secondary"
          >
            Previous
          </Button>
        )}
        {(rows[0]?.total ?? 0) > page * 100 && (
          <Button
            href={`/review?page=${page + 1}`}
            size="sm"
            variant="secondary"
          >
            Next
          </Button>
        )}
      </div>
      {/*
        Shown only when there is one. Most workspaces will have none for a
        long time, and a permanently empty section is how a screen teaches
        people to stop reading it.
      */}
      {renewals.length > 0 && (
        <>
          <h3 className="eyebrow-style">Renewals in the next 60 days</h3>
          {renewals.map((r) => (
            <div
              key={r.id}
              className="border-border flex justify-between gap-4 border-b py-3 text-[13px]"
            >
              <div>
                {r.company} · {r.name}
                <p className={r.overdue ? "text-danger" : "text-subtle"}>
                  {r.overdue ? "Was due " : "Renews "}
                  {r.renewalOn} · {r.owner ?? "No owner"} · $
                  {minorToDisplay(r.valueMinor)}
                </p>
              </div>
              <Button href={`/deals/${r.id}`} size="sm" variant="subtle">
                Open deal
              </Button>
            </div>
          ))}
        </>
      )}
      <h3 className="eyebrow-style">Active team commitments</h3>
      {!options.sprints.some((s) => s.status === "active") && (
        <p className="text-subtle text-[13px]">
          No team has an active sprint, so there are no commitments to review
          this week.{" "}
          <Button href="/sprints" size="none" variant="link">
            Plan one
          </Button>
        </p>
      )}
      {options.sprints
        .filter((s) => s.status === "active")
        .map((s) => (
          <div
            key={s.id}
            className="border-border flex justify-between gap-4 border-b py-3 text-sm"
          >
            <div>
              {s.team} · {s.name}
              <p className="text-subtle">
                {s.goal} · {s.done}/{s.total} completed · {s.endsOn}
              </p>
            </div>
            <Button
              href={`/tasks?sprint=${s.id}&team=${s.teamId}`}
              size="sm"
              variant="subtle"
            >
              Review tasks
            </Button>
          </div>
        ))}
    </section>
  );
}
