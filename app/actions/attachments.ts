"use server";

import { requireContext } from "@/lib/auth/context";
import { attachmentStore } from "@/lib/attachment-store";
import { listAttachments, removeAttachment } from "@/lib/db/attachments";
import { isAttachmentKind, type Attachment } from "@/lib/attachments";

/**
 * Listing and removal. Uploads go through /api/attachments instead, because
 * a server action's body is capped at 3 MB.
 */

export async function listAttachmentsAction(
  kind: unknown,
  targetId: unknown,
): Promise<{ files: Attachment[]; storage: boolean }> {
  const context = await requireContext();
  if (!context || !isAttachmentKind(kind) || typeof targetId !== "number")
    return { files: [], storage: false };
  const [files, store] = await Promise.all([
    listAttachments(context.org.id, kind, targetId),
    attachmentStore(),
  ]);
  return { files, storage: store !== null };
}

export async function removeAttachmentAction(
  id: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  if (typeof id !== "number") return { ok: false, error: "Unknown file." };
  const store = await attachmentStore();
  if (!store)
    return { ok: false, error: "File storage is not configured for this deployment." };
  return removeAttachment(context.org.id, context.user.id, context.org.role, store, id);
}
