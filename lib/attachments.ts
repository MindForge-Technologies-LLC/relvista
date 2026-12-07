/**
 * Attachment limits and helpers shared by the server and the browser, so the
 * upload control can refuse a file before sending it and the server says the
 * same thing in the same words when somebody skips the control.
 */

export const ATTACHMENT_KINDS = ["company", "contact", "deal"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

/** Matches the CHECK in migration 0059. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/**
 * Per workspace. A CRM's attachments are contracts, proposals and the odd
 * screenshot; a workspace past a gigabyte is using this as file storage, and
 * that should be a conversation rather than an invoice line nobody expected.
 */
export const WORKSPACE_ATTACHMENT_BYTES = 1024 * 1024 * 1024;

export type Attachment = {
  id: number;
  name: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
};

export function isAttachmentKind(value: unknown): value is AttachmentKind {
  return (
    typeof value === "string" &&
    (ATTACHMENT_KINDS as readonly string[]).includes(value)
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * A file name safe to store and to put in a Content-Disposition header: no
 * path, no control characters, at most 200 characters. The extension is
 * kept when the name has to be shortened, because it is the part people read.
 */
export function cleanFileName(input: string): string {
  const base = input.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, "").trim();
  if (!clean || clean === "." || clean === "..") return "file";
  if (clean.length <= 200) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 12 ? clean.slice(dot) : "";
  return clean.slice(0, 200 - ext.length) + ext;
}

/** A MIME type as the browser declared it, or the generic one. */
export function cleanContentType(input: string | null | undefined): string {
  const type = (input ?? "").trim().toLowerCase();
  return /^[a-z0-9][\w.+-]*\/[\w.+-]+$/.test(type) && type.length <= 120
    ? type
    : "application/octet-stream";
}
