import PageHeader from "@/components/_common/page-header";
import ActivityComposer from "@/components/activities/activity-composer";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { conversationOptions } from "@/lib/db/conversations";
export default async function NewActivity({
  searchParams,
}: {
  searchParams: Promise<{ deal?: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const [options, billing, params] = await Promise.all([
    conversationOptions(context.org.id),
    billingFor(context.org.id),
    searchParams,
  ]);
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader
          title="Log a conversation"
          description="Calls, meetings and notes linked to the customer and opportunity."
        />
        <ActivityComposer
          options={options}
          dealId={
            options.deals.find((d) => d.id === Number(params.deal))?.id ?? null
          }
          canEdit={billing.writable && context.org.role !== "viewer"}
        />
      </div>
    </section>
  );
}
