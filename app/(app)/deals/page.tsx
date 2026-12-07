import { billingFor } from "@/lib/db/billing";
import DealsBoard from "@/components/deals/deals-board";
import EmptyBoard from "@/components/deals/empty-board";
import { requireContext } from "@/lib/auth/context";
import { listCompanyOptions } from "@/lib/db/companies";
import { loadBoard } from "@/lib/db/deals";
import { listMembers } from "@/lib/db/org";

export default async function DealsPage() {
  const context = await requireContext();
  if (!context) return null;
  const billing = await billingFor(context.org.id);

  // Three independent reads against the same organisation, so they run
  // together: the board, and the two lists the New Deal dialog offers.
  const [board, companies, members] = await Promise.all([
    loadBoard(context.org.id),
    listCompanyOptions(context.org.id),
    listMembers(context.org.id),
  ]);
  if (!board) return <EmptyBoard />;

  /*
   * Whether this person may move a deal is decided from their membership
   * role, server-side. The board hides the controls when they may not — and
   * `moveDealAction` checks the same thing again, because a hidden control is
   * not a permission.
   */
  return (
    <DealsBoard
      board={board}
      canMove={billing.writable && context.org.role !== "viewer"}
      companies={companies}
      members={members}
    />
  );
}
