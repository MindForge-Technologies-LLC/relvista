import { consumeActionQuota } from "@/lib/db/action-rate-limit";
import { requireContext } from "@/lib/auth/context";
import { workspaceExportStream } from "@/lib/db/workspace-export";
export async function GET() {
  const c = await requireContext();
  if (!c) return new Response("Unauthorized", { status: 401 });
  if (!["owner", "admin"].includes(c.org.role))
    return new Response("Forbidden", { status: 403 });
  if (!(await consumeActionQuota(c.org.id, c.user.id, "export")))
    return new Response("Export rate limit exceeded", {
      status: 429,
      headers: { "Retry-After": "60", "Cache-Control": "no-store" },
    });
  return new Response(workspaceExportStream(c.org.id), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="workspace.json"',
      "Cache-Control": "private, no-store",
    },
  });
}
