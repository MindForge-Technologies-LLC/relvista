"use client";
import { useState, useTransition } from "react";
import { rotateEmailLogAddressAction } from "@/app/actions/email-log";
import Button from "@/components/_ui/button";
/** The member's private BCC address. Gmail inbox reading needs a paid Google
 * security assessment, so BCC is how Gmail users log mail (migration 0060). */
export default function EmailLogAddress({
  address,
  canEdit,
}: {
  address: string | null;
  canEdit: boolean;
}) {
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="border-border space-y-3 rounded-xl border p-5">
      <h3 className="text-sm font-medium">Log email by BCC</h3>
      {address ? (
        <>
          <p className="text-subtle text-sm">
            Add this address as BCC when you email a customer from Gmail,
            Outlook or any other app. The email is logged on every recipient
            who is a contact here. Only mail sent from your sign-in address is
            logged, and the message body is not stored.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="bg-muted rounded-lg px-3 py-2 font-mono text-[13px] break-all">
              {address}
            </code>
            <Button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(address);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
            {canEdit && (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    setCopied(false);
                    const r = await rotateEmailLogAddressAction();
                    setError(r.ok ? null : r.error);
                  })
                }
              >
                Replace address
              </Button>
            )}
          </div>
          <p className="text-subtle text-xs">
            Keep it private. If it leaks, replace it: the old address stops
            working at once.
          </p>
          {error && <p className="text-destructive text-sm">{error}</p>}
        </>
      ) : (
        <p className="text-subtle text-sm">
          Not available on this deployment yet.
        </p>
      )}
    </div>
  );
}
