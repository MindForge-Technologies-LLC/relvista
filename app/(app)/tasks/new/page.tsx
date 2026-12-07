import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { workOptions } from "@/lib/db/work-management";
import { companyChoices } from "@/lib/db/companies";
import { listMembers } from "@/lib/db/org";
import TaskEditor from "@/components/work/task-editor";
export default async function NewTaskPage({
  searchParams,
}: {
  searchParams: Promise<{ team?: string; deal?: string; contact?: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const params = await searchParams;
  const [options, companies, members, billing] = await Promise.all([
    workOptions(context.org.id),
    companyChoices(context.org.id),
    listMembers(context.org.id),
    billingFor(context.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href="/tasks" className="text-sm underline">
          All tasks
        </Link>
        <PageHeader title={<>New task</>} />
        <TaskEditor
          contactId={
            options.contacts.find((c) => c.id === Number(params.contact))?.id ??
            null
          }
          dealId={
            options.deals.find((d) => d.id === Number(params.deal))?.id ?? null
          }
          options={options}
          companies={companies}
          members={members}
          teamId={
            options.teams.find((t) => t.id === Number(params.team))?.id ?? null
          }
          canEdit={context.org.role !== "viewer" && billing.writable}
        />
      </div>
    </section>
  );
}
