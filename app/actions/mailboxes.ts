"use server";
import { planRefusal } from "@/lib/auth/plan";
import { consumeActionQuota } from "@/lib/db/action-rate-limit";
import { setMailboxAutoSync } from "@/lib/integrations/mailbox-scheduler";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { requireContext } from "@/lib/auth/context";
import { isProvider } from "@/lib/integrations/providers";
import {
  startConnection,
  syncMailbox,
  disconnectMailbox,
  shareMailboxItem,
} from "@/lib/integrations/mailboxes";
import { id } from "@/lib/validation";
export async function connectMailboxAction(
  provider: string,
  writeAccess = false,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("emailLogging");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  if (!isProvider(provider) || typeof writeAccess !== "boolean")
    return { ok: false as const, error: "Unknown provider." };
  try {
    return {
      ok: true as const,
      url: await startConnection(
        g.context.org.id,
        g.context.user.id,
        provider,
        writeAccess,
      ),
    };
  } catch {
    return {
      ok: false as const,
      error:
        "This provider is not configured. Ask the deployment owner to finish setup.",
    };
  }
}
export async function syncMailboxAction(provider: string, older = false) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("emailLogging");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  if (!isProvider(provider) || typeof older !== "boolean")
    return { ok: false as const, error: "Invalid sync request." };
  try {
    const count = await syncMailbox(
      g.context.org.id,
      g.context.user.id,
      provider,
      older,
    );
    refresh();
    return { ok: true as const, count };
  } catch {
    return {
      ok: false as const,
      error: "Sync failed. Reconnect if consent expired, or retry later.",
    };
  }
}
export async function disconnectMailboxAction(provider: string) {
  const c = await requireContext();
  if (!c || !isProvider(provider))
    return { ok: false as const, error: "Invalid connection." };
  await disconnectMailbox(c.org.id, c.user.id, provider);
  refresh();
  return { ok: true as const };
}
export async function shareMailboxItemAction(
  item: number,
  company: number,
  deal: number | null,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("emailLogging");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  if (!id(item) || !id(company) || (deal !== null && !id(deal)))
    return {
      ok: false as const,
      error: "Choose the account and optional deal.",
    };
  const r = await shareMailboxItem(
    g.context.org.id,
    g.context.user.id,
    item,
    company,
    deal,
  );
  if (r.ok) refresh();
  return r;
}

export async function setMailboxAutoSyncAction(
  provider: string,
  enabled: boolean,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("emailLogging");
  if (refused) return refused;
  const c = await requireContext();
  if (!c || !isProvider(provider) || typeof enabled !== "boolean")
    return { ok: false as const, error: "Invalid connection." };
  if (enabled) {
    const g = await writeContext();
    if (!g.ok) return g;
  }
  const result = await setMailboxAutoSync(
    c.org.id,
    c.user.id,
    provider,
    enabled,
  );
  if (result.ok) refresh();
  return result;
}

export async function mailboxOperationAction(
  provider: string,
  key: string,
  input: import("@/lib/mailbox-operations").MailboxOperation,
) {
  // The plan check comes first: hiding the page is not the gate.
  const refused = await planRefusal("emailLogging");
  if (refused) return refused;
  const g = await writeContext();
  if (!g.ok) return g;
  if (!isProvider(provider))
    return { ok: false as const, error: "Unknown provider." };
  if (
    !(await consumeActionQuota(
      g.context.org.id,
      g.context.user.id,
      "mailbox_write",
    ))
  )
    return {
      ok: false as const,
      error: "Too many mailbox operations. Try again in one minute.",
    };
  const { executeMailboxOperation } =
    await import("@/lib/integrations/mailbox-writes");
  const result = await executeMailboxOperation(
    g.context.org.id,
    g.context.user.id,
    provider,
    key,
    input,
  );
  refresh();
  return result;
}
