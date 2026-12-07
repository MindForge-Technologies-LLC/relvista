import InvitePeople from "@/components/invite/invite-people";
import { requireContext } from "@/lib/auth/context";
import { listInvitations } from "@/lib/db/invitations";
import { listMembers } from "@/lib/db/org";

/**
 * People, and the offers outstanding.
 *
 * The role decides what this page is: owners and admins get the form and the
 * list of invitations; everybody else gets the member list and a sentence
 * saying why there is no form. The actions check the same thing again,
 * because a hidden form is not a permission.
 */
export default async function InvitePage() {
  const context = await requireContext();
  if (!context) return null;

  const canInvite = context.org.role === "owner" || context.org.role === "admin";

  const [members, invitations] = await Promise.all([
    listMembers(context.org.id),
    // Not even read for somebody who may not act on them. Who has been
    // invited is management information, not a roster.
    canInvite ? listInvitations(context.org.id) : Promise.resolve([]),
  ]);

  return (
    <InvitePeople
      orgName={context.org.name}
      members={members}
      invitations={invitations}
      canInvite={canInvite}
      currentUserId={context.user.id}
      viewerRole={context.org.role}
    />
  );
}
