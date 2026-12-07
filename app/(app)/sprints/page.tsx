import { planGate } from "@/components/billing/upgrade-notice";
import EmptyState from "@/components/_common/empty-state";
import PageHeader from "@/components/_common/page-header";
import Button from "@/components/_ui/button";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { workOptions } from "@/lib/db/work-management";
import UrlFilters from "@/components/_common/url-filters";
export default async function SprintsPage({
  searchParams,
}: {
  searchParams: Promise<{ team?: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "teams");
  if (locked) return locked;
  const { team } = await searchParams;
  const [options, billing] = await Promise.all([
    workOptions(context.org.id),
    billingFor(context.org.id),
  ]);
  const chosen = options.teams.find((t) => t.id === Number(team));
  const sprints = options.sprints.filter(
    (s) => !chosen || s.teamId === chosen.id,
  );
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap justify-between gap-3">
          <PageHeader title={<>Team sprints</>} />
          <nav className="flex gap-4 text-[13px]">
            <Button
              variant="secondary"
              size="sm"
              href={`/tasks${chosen ? `?team=${chosen.id}` : ""}`}
            >
              Task board
            </Button>
            {["owner", "admin"].includes(context.org.role) &&
              billing.writable && (
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/sprints/new${chosen ? `?team=${chosen.id}` : ""}`}
                >
                  Plan sprint
                </Button>
              )}
          </nav>
        </div>
        <UrlFilters
          resultLabel={`Show ${sprints.length} sprints`}
          filters={[
            {
              name: "team",
              label: "Team",
              value: String(chosen?.id ?? "all"),
              defaultValue: "all",
              options: [
                { value: "all", label: "All teams" },
                ...options.teams.map((t) => ({
                  value: String(t.id),
                  label: t.name,
                })),
              ],
            },
          ]}
        />
        {!sprints.length && (
          <EmptyState
            title="No sprints yet"
            actions={[{ label: "Plan a sprint", href: "/sprints/new" }]}
          >
            A sprint is what one team commits to for a week or two: a goal, a
            start and end date, and the tasks that are in. Each team runs its
            own, one at a time. Create a team in the sidebar first if there
            is not one yet.
          </EmptyState>
        )}
        {sprints.map((s) => (
          <Link
            key={s.id}
            href={`/sprints/${s.id}`}
            className="bg-card border-border hover:bg-muted block space-y-2 rounded-xl border p-3"
          >
            <h3 className="font-medium">
              {s.name} · {s.status}
            </h3>
            <p className="text-subtle text-[13px]">
              {s.team} · {s.startsOn} – {s.endsOn} · {s.done}/{s.total} tasks
              done
            </p>
            <p className="text-[13px]">{s.goal}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
