import "server-only";
import { withOrg } from "./client";
import { billingWriteError } from "./billing";
import {
  MAX_ATTACHMENT_BYTES,
  WORKSPACE_ATTACHMENT_BYTES,
  cleanContentType,
  cleanFileName,
  formatBytes,
  isAttachmentKind,
  type Attachment,
  type AttachmentKind,
} from "@/lib/attachments";

/**
 * File attachments (migration 0059). Postgres decides who may see a file;
 * the bucket only stores bytes under a key the database hands out.
 *
 * The store is a parameter rather than an import so the database tests can
 * run against an in-memory map, and so nothing here depends on the Worker
 * runtime. `lib/attachment-store.ts` resolves the real R2 binding.
 */

/** The part of R2's binding this module uses. */
export type ObjectStore = {
  put(
    key: string,
    body: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
  delete(key: string): Promise<void>;
};

type Role = "owner" | "admin" | "member" | "viewer";
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const TABLE: Record<AttachmentKind, string> = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
};

export async function listAttachments(
  org: number,
  kind: AttachmentKind,
  targetId: number,
): Promise<Attachment[]> {
  if (!isAttachmentKind(kind) || !Number.isSafeInteger(targetId)) return [];
  return withOrg(org, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      content_type: string;
      size_bytes: string;
      uploaded_by: string | null;
      created_at: Date;
    }>(
      `SELECT a.id, a.name, a.content_type, a.size_bytes, u.name AS uploaded_by, a.created_at
         FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by
        WHERE a.kind = $1 AND a.target_id = $2 AND a.deleted_at IS NULL
        ORDER BY a.created_at DESC, a.id DESC`,
      [kind, targetId],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      contentType: r.content_type,
      sizeBytes: Number(r.size_bytes),
      uploadedBy: r.uploaded_by,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  });
}

export async function uploadAttachment(
  org: number,
  user: number,
  role: Role,
  store: ObjectStore,
  input: {
    kind: unknown;
    targetId: unknown;
    name: string;
    type: string | null;
    bytes: ArrayBuffer;
  },
): Promise<Result<{ id: number }>> {
  if (role === "viewer")
    return { ok: false, error: "Viewers cannot attach files." };
  const kind = input.kind;
  const targetId = Number(input.targetId);
  if (!isAttachmentKind(kind) || !Number.isSafeInteger(targetId) || targetId <= 0)
    return { ok: false, error: "Unknown record." };
  const size = input.bytes.byteLength;
  if (size === 0) return { ok: false, error: "That file is empty." };
  if (size > MAX_ATTACHMENT_BYTES)
    return {
      ok: false,
      error: `Files can be up to ${formatBytes(MAX_ATTACHMENT_BYTES)}.`,
    };
  const blocked = await billingWriteError(org);
  if (blocked) return { ok: false, error: blocked };

  const name = cleanFileName(input.name);
  const contentType = cleanContentType(input.type);
  const key = `org/${org}/${crypto.randomUUID()}`;
  let stored = false;

  try {
    return await withOrg(
      org,
      async (tx) => {
        // One upload at a time per workspace, so two uploads cannot both
        // read a total under the limit and together go over it.
        await tx.query("SELECT pg_advisory_xact_lock(59, $1::int)", [org]);
        const target = await tx.query(
          `SELECT 1 FROM ${TABLE[kind]} WHERE id = $1 AND deleted_at IS NULL`,
          [targetId],
        );
        if (!target.rowCount)
          return { ok: false as const, error: "That record is unavailable." };
        const used = await tx.query<{ total: string }>(
          "SELECT coalesce(sum(size_bytes), 0) AS total FROM attachments WHERE deleted_at IS NULL",
        );
        if (Number(used.rows[0]!.total) + size > WORKSPACE_ATTACHMENT_BYTES)
          return {
            ok: false as const,
            error: `This workspace has used its ${formatBytes(WORKSPACE_ATTACHMENT_BYTES)} of attachments. Remove some files first.`,
          };
        // The bytes go in before the row, inside the transaction: if the
        // upload fails nothing is recorded, and if the insert fails the
        // object is removed below. The remaining gap — a commit that fails
        // after both succeeded — leaves an unreferenced object, never a row
        // pointing at nothing.
        // Marked before the call: a put that throws may still have written.
        stored = true;
        await store.put(key, input.bytes, { httpMetadata: { contentType } });
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO attachments (org_id, kind, target_id, name, content_type, size_bytes, storage_key, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [org, kind, targetId, name, contentType, size, key, user],
        );
        return { ok: true as const, id: Number(rows[0]!.id) };
      },
      user,
    );
  } catch (error) {
    if (stored) await store.delete(key).catch(() => {});
    throw error;
  }
}

/**
 * Archive the row and delete the bytes. The row stays, so the history of
 * who attached and removed what is kept; the file itself is gone.
 */
export async function removeAttachment(
  org: number,
  user: number,
  role: Role,
  store: ObjectStore,
  id: number,
): Promise<Result> {
  if (role === "viewer")
    return { ok: false, error: "Viewers cannot remove files." };
  if (!Number.isSafeInteger(id) || id <= 0)
    return { ok: false, error: "Unknown file." };
  const blocked = await billingWriteError(org);
  if (blocked) return { ok: false, error: blocked };
  const key = await withOrg(
    org,
    async (tx) => {
      const { rows } = await tx.query<{ storage_key: string }>(
        `UPDATE attachments SET deleted_at = now(), deleted_by = $2
          WHERE id = $1 AND deleted_at IS NULL RETURNING storage_key`,
        [id, user],
      );
      return rows[0]?.storage_key ?? null;
    },
    user,
  );
  if (!key) return { ok: false, error: "That file was already removed." };
  // After the commit: a failed delete leaves an unreferenced object that
  // nobody can reach through the application, which is the safe direction.
  await store.delete(key).catch((error) =>
    console.error(
      JSON.stringify({ event: "attachment_delete_failed", id, error: String(error) }),
    ),
  );
  return { ok: true };
}

/** What a download needs, if this workspace can see the file. */
export async function attachmentForDownload(
  org: number,
  id: number,
): Promise<{ name: string; contentType: string; key: string } | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return withOrg(org, async (tx) => {
    const { rows } = await tx.query<{
      name: string;
      content_type: string;
      storage_key: string;
    }>(
      "SELECT name, content_type, storage_key FROM attachments WHERE id = $1 AND deleted_at IS NULL",
      [id],
    );
    const r = rows[0];
    return r
      ? { name: r.name, contentType: r.content_type, key: r.storage_key }
      : null;
  });
}
