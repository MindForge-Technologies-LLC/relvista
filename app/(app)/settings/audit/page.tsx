import { planGate } from "@/components/billing/upgrade-notice";
import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { listAudit } from "@/lib/db/audit";
import AuditLog from "@/components/_common/audit-log";
import UrlFilters from "@/components/_common/url-filters";
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string; before?: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "auditLog");
  if (locked) return locked;
  if (!["owner", "admin"].includes(context.org.role)) notFound();
  const params = await searchParams;
  const entities = [
    "organisations",
    "memberships",
    "invitations",
    "teams",
    "team_members",
    "pipelines",
    "pipeline_stages",
    "subscriptions",
    "companies",
    "deals",
    "contacts",
    "tasks",
    "sprints",
    "saved_reports",
  ];
  const entity = entities.includes(params.entity ?? "")
    ? params.entity
    : undefined;
  const before = Number(params.before);
  const events = await listAudit(
    context.org.id,
    entity,
    undefined,
    Number.isSafeInteger(before) && before > 0 ? before : undefined,
  );
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <Link href="/settings" className="text-sm underline">
          Workspace settings
        </Link>
        <PageHeader title={<>Audit log</>} />
        <p className="text-subtle text-sm">
          Configuration, access and work history. Recorded automatically;
          earlier changes cannot be reconstructed. System entries have no
          authenticated workspace actor.
        </p>
        <UrlFilters
          resultLabel="Show audit log"
          resetKeys={["before"]}
          filters={[
            {
              name: "entity",
              label: "Record type",
              value: entity ?? "all",
              defaultValue: "all",
              options: [
                { value: "all", label: "All records" },
                ...entities.map((e) => ({
                  value: e,
                  label: e.replaceAll("_", " "),
                })),
              ],
            },
          ]}
        />
        <AuditLog events={events} />
        {events.length === 100 && (
          <Link
            className="block underline"
            href={`/settings/audit?${new URLSearchParams({ ...(entity ? { entity } : {}), before: events[99].id })}`}
          >
            Older events
          </Link>
        )}
      </div>
    </section>
  );
}
