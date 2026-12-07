import FavoriteButton from "@/components/_common/favorite-button";
import { isFavorite } from "@/lib/db/saved-views";
import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { workOptions, workTaskDetail } from "@/lib/db/work-management";
import { companyChoices } from "@/lib/db/companies";
import { listMembers } from "@/lib/db/org";
import { id as validId } from "@/lib/validation";
import TaskEditor from "@/components/work/task-editor";
import AuditLog from "@/components/_common/audit-log";
export default async function TaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const id = Number((await params).id);
  if (!validId(id)) notFound();
  const [detail, options, companies, members, billing, starred] = await Promise.all([
    workTaskDetail(context.org.id, id),
    workOptions(context.org.id),
    companyChoices(context.org.id),
    listMembers(context.org.id),
    billingFor(context.org.id),
    isFavorite(context.org.id, context.user.id, "task", id),
  ]);
  if (!detail) notFound();
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href="/tasks" className="text-sm underline">
          All tasks
        </Link>
        <PageHeader
          title={
            <>
              {detail.task.title}
              {detail.task.archived ? " (archived)" : ""}
            </>
          }
        />
        <FavoriteButton
          kind="task"
          id={id}
          on={starred}
          label={detail.task.title}
        />
        <TaskEditor
          key={detail.task.revision}
          task={detail.task}
          options={options}
          companies={companies}
          members={members}
          canEdit={context.org.role !== "viewer" && billing.writable}
        />
        <h3 className="font-medium">Task history</h3>
        <AuditLog events={detail.history} />
      </div>
    </section>
  );
}
