import { planGate } from "@/components/billing/upgrade-notice";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { leadForms } from "@/lib/db/lead-forms";
import { listMembers } from "@/lib/db/org";
import { turnstileConfigured } from "@/lib/turnstile";
import PageHeader from "@/components/_common/page-header";
import FormBuilder from "@/components/forms/form-builder";
export default async function FormsSettings() {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "leadForms");
  if (locked) return locked;
  const [forms, members, billing] = await Promise.all([
    leadForms(c.org.id),
    listMembers(c.org.id),
    billingFor(c.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Lead forms"
        description="Publish an enquiry form that routes directly into your lead inbox."
      />
      {!turnstileConfigured() && (
        <p className="text-subtle text-sm">
          You can prepare drafts. Publishing requires bot verification
          credentials and approved hostnames on this deployment.
        </p>
      )}
      <FormBuilder
        forms={forms}
        members={members.filter((m) => m.role !== "viewer")}
        configured={turnstileConfigured()}
        canEdit={billing.writable && ["owner", "admin"].includes(c.org.role)}
      />
    </section>
  );
}
