import { crmRoute } from "@/lib/crm-api-route";
type Context = { params: Promise<{ resource: string }> };
export async function GET(request: Request, context: Context) {
  return crmRoute(request, await context.params);
}
export async function POST(request: Request, context: Context) {
  return crmRoute(request, await context.params);
}
