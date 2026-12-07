import { requireContext } from "@/lib/auth/context";
import { attachmentStore } from "@/lib/attachment-store";
import { attachmentForDownload } from "@/lib/db/attachments";

/**
 * Download a file. The row is read under the workspace's policy first, so a
 * file from another workspace is a 404 exactly like one that never existed.
 *
 * Always served as a download, never rendered: an uploaded HTML or SVG file
 * opened inline would run as this origin. `nosniff` and a sandbox CSP back
 * that up for any browser that ignores the disposition.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const context = await requireContext();
  if (!context) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const file = await attachmentForDownload(context.org.id, Number(id));
  if (!file) return new Response("Not found", { status: 404 });
  const store = await attachmentStore();
  const object = store ? await store.get(file.key) : null;
  if (!object) return new Response("Not found", { status: 404 });
  const ascii = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(object.body, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(object.size),
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    },
  });
}
