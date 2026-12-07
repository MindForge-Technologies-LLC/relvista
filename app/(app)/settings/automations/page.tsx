import { planGate } from "@/components/billing/upgrade-notice";
import PageHeader from "@/components/_common/page-header";
import Automations from "@/components/settings/automations";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { listMembers } from "@/lib/db/org";
import {
  automationStages,
  listAutomations,
  recentAutomationRuns,
} from "@/lib/db/automations";

/**
 * Settings → Automations. From the Twenty comparison: Twenty's workflows,
 * reduced to the rules a sales team writes — when a deal enters a stage, a
 * lead arrives or a task is done, create a task, notify or email someone.
 * Owners and admins manage them; everyone can read what runs.
 */
export default async function AutomationsSettings() {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "automations");
  if (locked) return locked;
  const [automations, stages, members, runs, billing] = await Promise.all([
    listAutomations(c.org.id),
    automationStages(c.org.id),
    listMembers(c.org.id),
    recentAutomationRuns(c.org.id),
    billingFor(c.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 overflow-auto p-6">
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title="Automations"
          description="When something changes in the pipeline, make sure somebody does something about it."
        />
        <Automations
          automations={automations}
          stages={stages}
          members={members
            .filter((m) => m.role !== "viewer")
            .map((m) => ({ id: m.id, name: m.name }))}
          runs={runs}
          canEdit={billing.writable && ["owner", "admin"].includes(c.org.role)}
        />
      </div>
    </section>
  );
}
