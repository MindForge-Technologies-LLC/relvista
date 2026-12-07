import { billingFor } from "@/lib/db/billing";
import { notFound } from "next/navigation";
import DealsBoard from "@/components/deals/deals-board";
import { requireContext } from "@/lib/auth/context";
import { listCompanyOptions } from "@/lib/db/companies";
import { loadBoard } from "@/lib/db/deals";
import { listMembers } from "@/lib/db/org";

/**
 * One pipeline's board.
 *
 * The id is matched inside the tenant scope, so a pipeline belonging to
 * another organisation does not resolve and this is a 404 — the same answer
 * as a pipeline that never existed, which is the answer that gives nothing
 * away. Falling back to the default board would quietly show a different
 * pipeline than the URL asked for.
 */
export default async function PipelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ pipeline: string }>;
  searchParams: Promise<{ deal?: string }>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const billing = await billingFor(context.org.id);

  const { pipeline } = await params;
  const id = Number(pipeline);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const [board, companies, members] = await Promise.all([
    loadBoard(context.org.id, id),
    listCompanyOptions(context.org.id),
    listMembers(context.org.id),
  ]);
  if (!board) notFound();

  const requestedDeal = Number((await searchParams).deal);
  const initialDealId = Number.isSafeInteger(requestedDeal) && requestedDeal > 0 ? requestedDeal : null;

  return (
    <DealsBoard
      key={`${id}:${initialDealId}`}
      initialDealId={initialDealId}
      board={board}
      canMove={billing.writable && context.org.role !== "viewer"}
      companies={companies}
      members={members}
    />
  );
}
