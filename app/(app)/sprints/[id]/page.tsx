import { planGate } from "@/components/billing/upgrade-notice";
import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { workOptions, sprintHistory } from "@/lib/db/work-management";
import { id as validId } from "@/lib/validation";
import SprintEditor from "@/components/work/sprint-editor";
import AuditLog from "@/components/_common/audit-log";
export default async function SprintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "teams");
  if (locked) return locked;
  const id = Number((await params).id);
  if (!validId(id)) notFound();
  const [options, history, billing] = await Promise.all([
    workOptions(context.org.id),
    sprintHistory(context.org.id, id),
    billingFor(context.org.id),
  ]);
  const sprint = options.sprints.find((s) => s.id === id);
  if (!sprint || !history) notFound();
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <nav className="flex gap-4 text-sm underline">
          <Link href="/sprints">All sprints</Link>
          <Link href={`/tasks?team=${sprint.teamId}&sprint=${id}`}>
            Sprint task board
          </Link>
        </nav>
        <PageHeader title={<>{sprint.name}</>} />
        <p>
          {sprint.team} · {sprint.status} · {sprint.done}/{sprint.total} tasks
          done
        </p>
        <SprintEditor
          key={sprint.revision}
          sprint={sprint}
          teams={options.teams}
          canEdit={
            ["owner", "admin"].includes(context.org.role) && billing.writable
          }
        />
        <h3 className="font-medium">Sprint and scope history</h3>
        <AuditLog events={history} />
      </div>
    </section>
  );
}
