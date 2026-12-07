"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import PlusIcon from "@/public/assets/images/_common/plus.svg";
import XIcon from "@/public/assets/images/companies/detail/x.svg";
import DynamicLabel from "@/components/_ui/dynamic-label";
import HoldToConfirm from "@/components/_ui/hold-to-confirm";
import MagneticDropZone from "@/components/_ui/magnetic-drop-zone";
import {
  listAttachmentsAction,
  removeAttachmentAction,
} from "@/app/actions/attachments";
import {
  MAX_ATTACHMENT_BYTES,
  formatBytes,
  type Attachment,
  type AttachmentKind,
} from "@/lib/attachments";

/**
 * Files on an account, contact or deal (migration 0059).
 *
 * The list loads itself, like custom fields, so the company panel and the
 * contact and deal pages can all drop it in. Uploads post to
 * /api/attachments one file at a time; several chosen at once go one after
 * another, so one file that is too large does not lose the others.
 */
export default function Attachments({
  kind,
  id,
  canEdit,
}: {
  kind: AttachmentKind;
  id: number;
  canEdit: boolean;
}) {
  const [files, setFiles] = useState<Attachment[] | null>(null);
  const [storage, setStorage] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("Drop files here, or click to attach");
  const [pending, start] = useTransition();

  const load = useCallback(async () => {
    const r = await listAttachmentsAction(kind, id);
    setFiles(r.files);
    setStorage(r.storage);
  }, [kind, id]);

  useEffect(() => {
    let active = true;
    listAttachmentsAction(kind, id)
      .then((r) => {
        if (!active) return;
        setFiles(r.files);
        setStorage(r.storage);
      })
      .catch(() => active && setMessage("Could not load files."));
    return () => {
      active = false;
    };
  }, [kind, id]);

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setMessage("");
    const problems: string[] = [];
    const all = Array.from(list);
    let done = 0;
    for (const [i, file] of all.entries()) {
      setLabel(all.length > 1 ? `Uploading ${i + 1} of ${all.length}` : "Uploading 1 file");
      if (file.size > MAX_ATTACHMENT_BYTES) {
        problems.push(`${file.name}: files can be up to ${formatBytes(MAX_ATTACHMENT_BYTES)}.`);
        continue;
      }
      const body = new FormData();
      body.set("kind", kind);
      body.set("targetId", String(id));
      body.set("file", file);
      try {
        const response = await fetch("/api/attachments", { method: "POST", body });
        const r = (await response.json()) as { ok: boolean; error?: string };
        if (!r.ok) problems.push(`${file.name}: ${r.error ?? "upload failed."}`);
        else done += 1;
      } catch {
        problems.push(`${file.name}: upload failed.`);
      }
    }
    await load().catch(() => {});
    setBusy(false);
    setMessage(problems.join(" "));
    setLabel(done ? `Attached ${done} ${done === 1 ? "file" : "files"}` : "Drop files here, or click to attach");
    if (done) setTimeout(() => setLabel("Drop files here, or click to attach"), 2500);
  }

  // Called once the hold has completed and the undo window has closed.
  function remove(file: Attachment) {
    start(async () => {
      const r = await removeAttachmentAction(file.id);
      if (!r.ok) setMessage(r.error);
      await load().catch(() => {});
    });
  }

  if (files === null)
    return message ? <p role="alert" className="text-[13px]">{message}</p> : null;

  return (
    <div className="space-y-2">
      {files.length === 0 ? (
        <p className="text-subtle text-[13px]">No files yet.</p>
      ) : (
        <ul className="divide-border divide-y">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 py-1.5 text-[13px]">
              <a
                href={`/api/attachments/${f.id}`}
                className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
                title={f.name}
              >
                {f.name}
              </a>
              <span className="text-subtle shrink-0 tabular-nums">
                {formatBytes(f.sizeBytes)}
              </span>
              {canEdit && (
                <HoldToConfirm
                  label={`Hold to remove ${f.name}`}
                  disabled={pending}
                  onConfirm={() => remove(f)}
                >
                  <XIcon aria-hidden className="size-4" />
                </HoldToConfirm>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && storage && (
        <>
          <MagneticDropZone onFiles={(list) => void upload(list)} disabled={busy}>
            <span className="text-foreground inline-flex items-center gap-1.5 text-[13px] font-medium">
              <PlusIcon aria-hidden className="size-4" />
              <DynamicLabel>{label}</DynamicLabel>
            </span>
          </MagneticDropZone>
          <p className="text-subtle text-[12px]">
            Up to {formatBytes(MAX_ATTACHMENT_BYTES)} each. Hold × to remove a file.
          </p>
        </>
      )}
      {canEdit && !storage && (
        <p className="text-subtle text-[12px]">File storage is not configured for this deployment.</p>
      )}
      {message && (
        <p role="alert" className="text-[13px]">
          {message}
        </p>
      )}
    </div>
  );
}
