import { crmRoute } from "@/lib/crm-api-route";
type Context = { params: Promise<{ resource: string; id: string }> };
export async function GET(request: Request, context: Context) {
  return crmRoute(request, await context.params);
}
export async function PATCH(request: Request, context: Context) {
  return crmRoute(request, await context.params);
}
export async function DELETE(request: Request, context: Context) {
  return crmRoute(request, await context.params);
}
