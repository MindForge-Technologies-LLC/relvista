import { planGate } from "@/components/billing/upgrade-notice";
import { billingFor } from "@/lib/db/billing";
import { notFound } from "next/navigation";
import TeamView from "@/components/teams/team-view";
import { requireContext } from "@/lib/auth/context";
import { listMembers } from "@/lib/db/org";
import { teamBySlug } from "@/lib/db/teams";

/**
 * One team.
 *
 * This route has existed since the prototype, where it was reached from
 * three hardcoded links — "Strategic AEs", "Mid Market", "SDR Team" — to a
 * placeholder. Teams are rows now, so the slug is one this organisation
 * made.
 *
 * A slug that does not resolve is a 404 rather than an empty page: it is
 * either another organisation's team or one that was archived, and both
 * are wrong addresses rather than empty ones.
 */
export default async function TeamPage({
  params,
}: {
  params: Promise<{ team: string }>;
}) {
  const { team: slug } = await params;

  const context = await requireContext();
  if (!context) return null;
  const locked = await planGate(context.org.id, "teams");
  if (locked) return locked;
  const billing = await billingFor(context.org.id);

  const [team, members] = await Promise.all([
    teamBySlug(context.org.id, slug),
    listMembers(context.org.id),
  ]);
  if (!team) notFound();

  return (
    <TeamView
      team={team}
      members={members}
      canManage={billing.writable && (context.org.role === "owner" || context.org.role === "admin")}
    />
  );
}
