"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { lifecycleDeal, stakeholder } from "@/lib/db/opportunities";
export async function lifecycleDealAction(
  deal: number,
  revision: number,
  change: Parameters<typeof lifecycleDeal>[4],
) {
  const g = await writeContext();
  if (!g.ok) return g;
  const r = await lifecycleDeal(
    g.context.org.id,
    g.context.user.id,
    deal,
    revision,
    change,
  );
  if (r.ok) refresh();
  return r;
}
export async function stakeholderAction(
  deal: number,
  contact: number,
  role: string,
  remove = false,
) {
  const g = await writeContext();
  if (!g.ok) return g;
  const r = await stakeholder(
    g.context.org.id,
    g.context.user.id,
    deal,
    contact,
    role,
    remove,
  );
  if (r.ok) refresh();
  return r;
}
