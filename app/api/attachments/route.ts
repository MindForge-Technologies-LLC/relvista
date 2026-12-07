import { requireContext } from "@/lib/auth/context";
import { attachmentStore } from "@/lib/attachment-store";
import { uploadAttachment } from "@/lib/db/attachments";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments";

/**
 * Upload one file to an account, contact or deal.
 *
 * A route handler rather than a server action: actions are capped at 3 MB
 * (next.config.ts), and raising that cap would raise it for every action.
 *
 * Same-origin only. Clerk's session cookie is SameSite=Lax, which already
 * keeps it off a cross-site POST, and checking the browser's own
 * Sec-Fetch-Site / Origin makes that explicit rather than inherited.
 */
function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  return !origin || new URL(origin).host === new URL(request.url).host;
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ ok: false, error: "Cross-site upload refused." }, { status: 403 });
  const context = await requireContext();
  if (!context)
    return Response.json({ ok: false, error: "You are not signed in." }, { status: 401 });
  const length = Number(request.headers.get("content-length") ?? 0);
  // Multipart framing adds a little; anything far past the limit is refused
  // before the body is read.
  if (length > MAX_ATTACHMENT_BYTES + 64 * 1024)
    return Response.json({ ok: false, error: "Files can be up to 10.0 MB." }, { status: 413 });
  const store = await attachmentStore();
  if (!store)
    return Response.json(
      { ok: false, error: "File storage is not configured for this deployment." },
      { status: 503 },
    );
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ ok: false, error: "Invalid upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File))
    return Response.json({ ok: false, error: "Choose a file." }, { status: 400 });
  const result = await uploadAttachment(
    context.org.id,
    context.user.id,
    context.org.role,
    store,
    {
      kind: form.get("kind"),
      targetId: form.get("targetId"),
      name: file.name,
      type: file.type,
      bytes: await file.arrayBuffer(),
    },
  );
  return Response.json(result, { status: result.ok ? 201 : 400 });
}
