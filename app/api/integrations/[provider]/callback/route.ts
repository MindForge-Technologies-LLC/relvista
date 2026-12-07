import { requireContext } from "@/lib/auth/context";
import { isProvider } from "@/lib/integrations/providers";
import { finishConnection } from "@/lib/integrations/mailboxes";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  const c = await requireContext();
  if (!c)
    return new Response("Sign in to complete the connection", { status: 401 });
  const { provider } = await params;
  if (!isProvider(provider))
    return new Response("Unknown provider", { status: 404 });
  const p = new URL(request.url).searchParams;
  try {
    await finishConnection(
      c.org.id,
      c.user.id,
      provider,
      p.get("state") ?? "",
      p.get("code") ?? "",
    );
    return Response.redirect(
      new URL("/settings/integrations?connected=true", request.url),
      303,
    );
  } catch {
    return Response.redirect(
      new URL("/settings/integrations?error=authorization", request.url),
      303,
    );
  }
}
