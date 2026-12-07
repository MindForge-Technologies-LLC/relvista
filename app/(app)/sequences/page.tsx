import { planGate } from "@/components/billing/upgrade-notice";
import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { billingFor } from "@/lib/db/billing";
import { deliveryConfigured } from "@/lib/db/delivery";
import type { SequenceStep } from "@/lib/db/sequences";
import PageHeader from "@/components/_common/page-header";
import SequenceManager from "@/components/sequences/sequence-manager";
export default async function Sequences() {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "sequences");
  if (locked) return locked;
  const [data, b] = await Promise.all([
    withOrg(c.org.id, async (tx) => ({
      sequences: (
        await tx.query<{
          id: number;
          name: string;
          paused: boolean;
          steps: SequenceStep[];
        }>(
          "SELECT id::float8 AS id,name,paused,steps FROM email_sequences ORDER BY id DESC",
        )
      ).rows,
      contacts: (
        await tx.query<{ id: number; name: string }>(
          "SELECT id::float8 AS id,name FROM contacts WHERE deleted_at IS NULL AND email IS NOT NULL ORDER BY name",
        )
      ).rows,
      enrollments: (
        await tx.query<{
          id: number;
          sequence: string;
          contact: string;
          status: string;
          step: number;
        }>(
          "SELECT e.id::float8 AS id,s.name AS sequence,c.name AS contact,e.status,e.step_index AS step FROM sequence_enrollments e JOIN email_sequences s ON s.id=e.sequence_id JOIN contacts c ON c.id=e.contact_id ORDER BY e.id DESC LIMIT 200",
        )
      ).rows,
    })),
    billingFor(c.org.id),
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Email sequences"
        description="Consent-based follow-ups with scheduled steps, pause controls and unsubscribe handling."
      />
      {(!deliveryConfigured() || !process.env.EMAIL_POSTAL_ADDRESS) && (
        <p className="text-subtle text-sm">
          Sending is disabled until transactional email, encryption and the
          business postal address are configured.
        </p>
      )}
      <SequenceManager
        {...data}
        canEdit={b.writable && c.org.role !== "viewer"}
        canManage={b.writable && ["owner", "admin"].includes(c.org.role)}
      />
    </section>
  );
}
