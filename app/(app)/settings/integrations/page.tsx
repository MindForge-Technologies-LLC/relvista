import { planGate } from "@/components/billing/upgrade-notice";
import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { billingFor } from "@/lib/db/billing";
import { conversationOptions } from "@/lib/db/conversations";
import { providerConfigured } from "@/lib/integrations/providers";
import MailboxComposer from "@/components/settings/mailbox-composer";
import EmailLogAddress from "@/components/settings/email-log-address";
import { emailLogAddress } from "@/lib/db/email-log";
import PageHeader from "@/components/_common/page-header";
import MailboxSettings, {
  type MailboxItem,
} from "@/components/settings/mailbox-settings";
export default async function Integrations({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const c = await requireContext();
  if (!c) return null;
  const locked = await planGate(c.org.id, "emailLogging");
  if (locked) return locked;
  // Viewers cannot write activities, so they get no logging address.
  const canLog = c.org.role !== "viewer";
  const [data, options, b, p, logAddress] = await Promise.all([
    withOrg(
      c.org.id,
      async (tx) => ({
        connections: (
          await tx.query<{
            provider: string;
            lastSync: string | null;
            more: boolean;
            autoSync: boolean;
            writeAccess: boolean;
            syncError: string | null;
          }>(
            `SELECT provider,write_access AS "writeAccess",auto_sync AS "autoSync",sync_error AS "syncError",last_synced_at::text AS "lastSync",(COALESCE((sync_state->'mail'->>'full')::boolean,true) OR COALESCE((sync_state->'calendar'->>'full')::boolean,true) OR sync_state->'mail'->>'cursor' IS NOT NULL OR sync_state->'calendar'->>'cursor' IS NOT NULL OR COALESCE(jsonb_array_length(sync_state->'mail'->'pending'),0)>0) AS more FROM mailbox_connections WHERE deleted_at IS NULL`,
          )
        ).rows,
        operations: (
          await tx.query<{
            id: string;
            kind: string;
            status: string;
            error: string | null;
          }>(
            "SELECT id,kind,status,error FROM mailbox_operations ORDER BY id DESC LIMIT 20",
          )
        ).rows,
        items: (
          await tx.query<MailboxItem>(
            `SELECT m.id::float8 AS id,c.provider,m.remote_etag AS etag,m.ends_at::text AS "endsAt",subject,sender,kind,occurred_at::text AS "occurredAt",shared_activity_id IS NOT NULL AS shared,occurred_at<=now() AS shareable FROM mailbox_items m JOIN mailbox_connections c ON c.id=m.connection_id WHERE m.deleted_at IS NULL ORDER BY occurred_at DESC,m.id DESC LIMIT 200`,
          )
        ).rows,
      }),
      c.user.id,
    ),
    conversationOptions(c.org.id),
    billingFor(c.org.id),
    searchParams,
    canLog ? emailLogAddress(c.org.id, c.user.id) : null,
  ]);
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Email and calendar connections"
        description="Private previews, optional sending and calendar editing, and deliberate sharing into customer history."
      />
      {canLog && (
        <EmailLogAddress
          address={logAddress}
          canEdit={b.writable}
        />
      )}
      {b.writable && c.org.role !== "viewer" && (
        <MailboxComposer
          providers={data.connections
            .filter((v) => v.writeAccess)
            .map((v) => v.provider)}
          events={data.items.filter((v) => v.kind === "meeting")}
          operations={data.operations}
        />
      )}
      <MailboxSettings
        {...data}
        {...options}
        available={{
          google: providerConfigured("google"),
          microsoft: providerConfigured("microsoft"),
        }}
        canEdit={b.writable && c.org.role !== "viewer"}
        error={p.error}
      />
    </section>
  );
}
