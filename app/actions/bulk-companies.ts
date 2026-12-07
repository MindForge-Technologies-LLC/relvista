"use server";
import { refresh } from "next/cache";
import { writeContext } from "@/lib/auth/write-context";
import { bulkCompanySegment } from "@/lib/db/bulk-companies";
export async function bulkCompanySegmentAction(
  records: { id: number; revision: number }[],
  segment: string,
) {
  const g = await writeContext();
  if (!g.ok) return g;
  const result = await bulkCompanySegment(
    g.context.org.id,
    g.context.user.id,
    records,
    segment,
  );
  if (result.ok) refresh();
  return result;
}
