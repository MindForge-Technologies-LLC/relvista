import type { Metadata } from "next";
import AcceptInvite from "@/components/invite/accept-invite";
import { currentDbUser } from "@/lib/auth/context";
import { previewInvitation } from "@/lib/db/invitations";

/**
 * Redeeming an invitation.
 *
 * ## Why this route is outside the (app) group
 *
 * That layout hands anybody without an organisation a fresh workspace of
 * their own. An invited colleague signing in underneath it would therefore
 * be given an empty company a moment before they could join the one that
 * invited them — the exact outcome invitations exist to prevent. So this
 * page resolves the Clerk user itself and never calls `requireContext`.
 *
 * ## Why every refusal gets its own sentence
 *
 * "Invalid link" leaves somebody unable to tell whether to ask for a new
 * invitation, sign in differently, or give up. Expired, withdrawn, already
 * used and sent-to-another-address are four different problems with four
 * different fixes, and the preview distinguishes them.
 */

export const metadata: Metadata = {
  title: "Join a workspace",
  // An invitation link is a bearer credential; it has no business in a
  // search index or in a crawler's logs.
  robots: { index: false, follow: false },
};

const REFUSAL: Record<string, { title: string; detail: string }> = {
  missing: {
    title: "This link is not valid",
    detail:
      "Check it was copied in full. If it keeps failing, ask whoever invited you for a new one.",
  },
  accepted: {
    title: "This invitation has already been used",
    detail: "If that was you, sign in and you are already a member.",
  },
  revoked: {
    title: "This invitation was withdrawn",
    detail: "Ask whoever invited you to send a new one.",
  },
  expired: {
    title: "This invitation has expired",
    detail: "Invitations last 14 days. Ask for a new one.",
  },
};

export default async function JoinPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invitation = await previewInvitation(token);

  if (invitation.status !== "ok") {
    const refusal = REFUSAL[invitation.status] ?? REFUSAL.missing!;
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <h1 className="caption-style font-medium">{refusal.title}</h1>
          <p className="text-subtle mt-2 text-[13px] leading-relaxed">
            {refusal.detail}
          </p>
        </div>
      </main>
    );
  }

  const user = await currentDbUser();

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <AcceptInvite
          token={token}
          orgName={invitation.orgName}
          role={invitation.role}
          invitedEmail={invitation.email}
          signedIn={user !== null}
          signInHref={`/sign-in?redirect_url=${encodeURIComponent(`/join/${token}`)}`}
        />
      </div>
    </main>
  );
}
