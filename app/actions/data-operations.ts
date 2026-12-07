"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { requireContext } from "@/lib/auth/context";
import { withOrg } from "@/lib/db/client";
import { mergeRecords } from "@/lib/db/data-operations";
import { text } from "@/lib/validation";
export async function mergeRecordsAction(
  kind: "companies" | "contacts",
  source: number,
  target: number,
) {
  const g = await writeContext(true);
  if (!g.ok) return g;
  const r = await mergeRecords(
    g.context.org.id,
    g.context.user.id,
    kind,
    source,
    target,
  );
  if (r.ok) refresh();
  return r;
}
/** A closure request is available even after trial expiry. Physical erasure
 * needs a privileged, reviewed operation because application history is immutable. */
export async function closureRequestAction(
  confirmation: string,
  reason: string,
  cancel = false,
) {
  const c = await requireContext();
  if (!c || c.org.role !== "owner")
    return { ok: false, error: "Only a workspace owner can request closure." };
  if (
    confirmation !== c.org.name ||
    !text(reason, 2000) ||
    typeof cancel !== "boolean"
  )
    return { ok: false, error: "Type the workspace name exactly." };
  await withOrg(
    c.org.id,
    async (tx) => {
      if (cancel)
        await tx.query(
          "UPDATE closure_requests SET status='canceled',resolved_at=now() WHERE status='requested'",
        );
      else
        await tx.query(
          "INSERT INTO closure_requests(org_id,requested_by,reason) VALUES($1,$2,$3) ON CONFLICT(org_id) WHERE status='requested' DO NOTHING",
          [c.org.id, c.user.id, reason],
        );
    },
    c.user.id,
  );
  refresh();
  return { ok: true };
}
