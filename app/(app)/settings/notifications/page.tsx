import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { deliveryConfigured } from "@/lib/db/delivery";
import PageHeader from "@/components/_common/page-header";
import DeliveryPreferences from "@/components/settings/delivery-preferences";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
export default async function Notifications() {
  const c = await requireContext();
  if (!c) return null;
  const data = await withOrg(c.org.id, async (tx) => ({
    preferences: (
      await tx.query<{ email_enabled: boolean; weekly_digest: boolean }>(
        "SELECT email_enabled,weekly_digest FROM delivery_preferences WHERE user_id=$1",
        [c.user.id],
      )
    ).rows[0],
    logs: (
      await tx.query<{
        id: string;
        kind: string;
        recipient: string;
        status: string;
        attempts: number;
        last_error: string | null;
        delivered_at: Date | null;
        bounced_at: Date | null;
      }>(
        `SELECT id,kind,recipient,status,attempts,last_error,delivered_at,bounced_at FROM delivery_outbox WHERE $1::boolean OR user_id=$2 ORDER BY id DESC LIMIT 100`,
        [["owner", "admin"].includes(c.org.role), c.user.id],
      )
    ).rows,
  }));
  return (
    <section className="min-h-0 flex-1 space-y-6 overflow-auto p-6">
      <PageHeader
        title="Notifications and delivery"
        description={
          deliveryConfigured()
            ? "Reminders follow the workspace timezone. Weekly digests are sent once per week when enabled."
            : "Email delivery is not configured on this deployment. In-app notifications remain available."
        }
      />
      <DeliveryPreferences
        email={data.preferences?.email_enabled ?? true}
        digest={data.preferences?.weekly_digest ?? false}
      />
      <h3 className="eyebrow-style">Recent delivery attempts</h3>
      <Table>
        <TableHeader>
          <TableRow>
            {["Kind", "Recipient", "Status", "Attempts", "Result"].map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.logs.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.kind}</TableCell>
              <TableCell>{l.recipient}</TableCell>
              <TableCell>
                {l.bounced_at
                  ? "Bounced / complained"
                  : l.delivered_at
                    ? "Delivered"
                    : l.status === "sent"
                      ? "Accepted by email provider"
                      : l.status}
              </TableCell>
              <TableCell>{l.attempts}</TableCell>
              <TableCell>{l.last_error ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
