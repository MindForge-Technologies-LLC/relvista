"use client";
import { useState, useTransition } from "react";
import {
  setMailboxAutoSyncAction,
  connectMailboxAction,
  syncMailboxAction,
  disconnectMailboxAction,
  shareMailboxItemAction,
} from "@/app/actions/mailboxes";
import Button from "@/components/_ui/button";
import FormChoice from "@/components/_common/form-choice";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";
export type MailboxItem = {
  id: number;
  subject: string;
  sender: string;
  kind: string;
  occurredAt: string;
  shared: boolean;
  shareable: boolean;
  provider: string;
  etag: string | null;
  endsAt: string | null;
};
export default function MailboxSettings({
  connections,
  items,
  companies,
  deals,
  available,
  canEdit,
  error,
}: {
  connections: {
    provider: string;
    lastSync: string | null;
    more: boolean;
    autoSync: boolean;
    syncError: string | null;
  }[];
  items: MailboxItem[];
  companies: { id: number; name: string }[];
  deals: { id: number; name: string; companyId: number }[];
  available: Record<string, boolean>;
  canEdit: boolean;
  error?: string;
}) {
  const [pending, start] = useTransition(),
    [message, setMessage] = useState(
      error
        ? "Authorization did not complete. Reconnect from the same workspace."
        : "",
    ),
    [company, setCompany] = useState("none"),
    [deal, setDeal] = useState("none");
  function run(
    fn: () => Promise<{ ok: boolean; error?: string; url?: string }>,
  ) {
    start(async () => {
      try {
        const r = await fn();
        if (r.ok && r.url) window.location.assign(r.url);
        else setMessage(r.ok ? "Updated." : (r.error ?? "Could not update."));
      } catch {
        setMessage("Could not update connection.");
      }
    });
  }
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {["google", "microsoft"].map((p) => {
          const c = connections.find((c) => c.provider === p);
          return (
            <div
              key={p}
              className="border-border space-y-3 rounded-xl border p-5"
            >
              <h3 className="text-sm font-medium">
                {p === "google" ? "Google Workspace" : "Microsoft 365"}
              </h3>
              <p className="text-subtle text-sm">
                {c
                  ? `Connected · last synced ${c.lastSync ?? "never"}`
                  : available[p]
                    ? "Ready to connect"
                    : "Provider setup required"}
              </p>
              {c && (
                <>
                  <FormChoice
                    label="Background sync"
                    value={String(c.autoSync)}
                    disabled={pending || (!canEdit && !c.autoSync)}
                    onChange={(v) =>
                      run(() => setMailboxAutoSyncAction(p, v === "true"))
                    }
                    options={[
                      { value: "false", label: "Manual only" },
                      {
                        value: "true",
                        label: "Sync changes automatically",
                      },
                    ]}
                  />
                  {c.syncError && (
                    <p role="status" className="text-danger text-sm">
                      {c.syncError}
                    </p>
                  )}
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pending || !canEdit || !available[p]}
                  onClick={() => run(() => connectMailboxAction(p))}
                >
                  {c ? "Reconnect" : "Connect"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pending || !canEdit || !available[p]}
                  onClick={() => run(() => connectMailboxAction(p, true))}
                >
                  Authorize sending & calendar edits
                </Button>
                {c && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={pending || !canEdit}
                      onClick={() => run(() => syncMailboxAction(p))}
                    >
                      Sync changes
                    </Button>
                    {c.more && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={pending || !canEdit}
                        onClick={() => run(() => syncMailboxAction(p, true))}
                      >
                        Continue sync
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="subtle"
                      disabled={pending}
                      onClick={() => run(() => disconnectMailboxAction(p))}
                    >
                      Disconnect
                    </Button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-subtle text-sm">
        Opt-in background sync checks changes approximately every 15 minutes
        when the scheduler runs. Initial sync and recovery advance one page per
        run; Continue sync advances another page. Google covers primary-calendar
        events only (log Gmail by BCC, above); Microsoft covers Inbox mail and
        a rolling primary-calendar window (30 days back, 90 days ahead). Only
        you can see these previews. Email bodies and attachments are not
        fetched; calendar responses may include event details, but only preview
        fields are stored. Sharing copies the selected entry into permanent
        workspace activity history. Disconnect clears local credentials and
        private previews; revoke provider consent in your Google or Microsoft
        account to remove the external grant.
      </p>
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <FormChoice
          label="Share with account"
          disabled={pending || !canEdit}
          value={company}
          onChange={(v) => {
            setCompany(v);
            setDeal("none");
          }}
          options={[
            { value: "none", label: "Choose account" },
            ...companies.map((c) => ({ value: String(c.id), label: c.name })),
          ]}
        />
        <FormChoice
          label="Optional deal"
          disabled={pending || !canEdit}
          value={deal}
          onChange={setDeal}
          options={[
            { value: "none", label: "No deal" },
            ...deals
              .filter((d) => d.companyId === Number(company))
              .map((d) => ({ value: String(d.id), label: d.name })),
          ]}
        />
      </div>
      {/* Cells never wrap, so on a phone this table is wider than the
         screen. It scrolls inside its own box, as the report tables do,
         rather than dragging the whole page and its filters sideways. */}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {["Type", "Subject / sender", "When", "Sharing"].map((h) => (
                <TableHead key={h}>{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((i) => (
              <TableRow key={i.id}>
                <TableCell>{i.kind}</TableCell>
                <TableCell>
                  {i.subject || "(No subject)"}
                  <p className="text-subtle text-xs">{i.sender}</p>
                </TableCell>
                <TableCell>{i.occurredAt}</TableCell>
                <TableCell>
                  {i.shared ? (
                    "Shared"
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        !canEdit ||
                        pending ||
                        company === "none" ||
                        !i.shareable
                      }
                      onClick={() =>
                        run(() =>
                          shareMailboxItemAction(
                            i.id,
                            Number(company),
                            deal === "none" ? null : Number(deal),
                          ),
                        )
                      }
                    >
                      Share to CRM
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {!items.length && (
        <p className="text-subtle text-sm">
          Connect a provider and sync to preview messages and meetings.
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
