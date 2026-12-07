import { planGate } from "@/components/billing/upgrade-notice";
import PageHeader from "@/components/_common/page-header";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { workOptions } from "@/lib/db/work-management";
import SprintEditor from "@/components/work/sprint-editor";
export default async function NewSprintPage({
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
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href="/sprints" className="underline">
          All sprints
        </Link>
        <PageHeader title={<>Plan a team sprint</>} />
        <SprintEditor
          teams={options.teams}
          teamId={options.teams.find((t) => t.id === Number(team))?.id}
          canEdit={
            ["owner", "admin"].includes(context.org.role) && billing.writable
          }
        />
      </div>
    </section>
  );
}
