import type { Metadata } from "next";
import { SignOutButton } from "@clerk/nextjs";
import Button from "@/components/_ui/button";
import { providerName, supportEmail } from "@/lib/company";

/**
 * Self-hosted installs have one workspace (lib/self-hosted.ts). Somebody who signs in without an invitation
 * after it exists lands here instead of getting a workspace of their own.
 */
export const metadata: Metadata = {
  title: "Ask for an invitation",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function NotInvitedPage() {
  const email = supportEmail();
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="max-w-sm text-center">
        <h1 className="caption-style font-medium">You need an invitation to this workspace</h1>
        <p className="text-subtle mt-2 text-[13px] leading-relaxed">
          This Relvista is run by {providerName()} and already has its workspace. Ask an owner or admin to invite
          the email address you signed in with{email ? <>, or write to <a className="underline" href={`mailto:${email}`}>{email}</a></> : null}.
        </p>
        <SignOutButton redirectUrl="/sign-in">
          <Button variant="secondary" size="sm" className="mt-5">
            Sign out
          </Button>
        </SignOutButton>
      </div>
    </main>
  );
}
