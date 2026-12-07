"use client";

import { useState, useTransition } from "react";
import Button from "@/components/_ui/button";
import { acceptInvitationAction } from "@/app/actions/invitations";

/**
 * The join screen's one button.
 *
 * Accepting is a click rather than something the page does as it renders.
 * Joining a workspace is a state change, and a GET that makes one is a GET
 * a link-preview fetcher, a prefetch or an over-eager mail scanner will make
 * on the recipient's behalf — accepting the invitation before they have read
 * the page, or burning it entirely.
 */
export default function AcceptInvite({
  token,
  orgName,
  role,
  invitedEmail,
  signedIn,
  signInHref,
}: {
  token: string;
  orgName: string;
  role: string;
  invitedEmail: string;
  signedIn: boolean;
  signInHref: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function accept() {
    setError(null);
    startTransition(async () => {
      const result = await acceptInvitationAction(token);

      if (!result.ok) {
        setError(result.error);
        return;
      }

      const channel = new BroadcastChannel("crm-workspace");
      channel.postMessage(result.slug);
      channel.close();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Joining changes workspace; discard tenant-scoped stores and router cache.
      window.location.assign("/companies");
    });
  }

  return (
    <div className="flex flex-col gap-4 text-center">
      <div>
        <h1 className="h2-style">Join {orgName}</h1>
        <p className="text-subtle mt-2 text-[13px] leading-relaxed">
          You have been invited to {orgName} as a{" "}
          <span className="text-foreground">{role}</span>, at{" "}
          <span className="text-foreground">{invitedEmail}</span>.
        </p>
      </div>

      {signedIn ? (
        <Button variant="primary" disabled={pending} onClick={accept}>
          {pending ? "Joining…" : `Join ${orgName}`}
        </Button>
      ) : (
        <>
          {/*
            The sign-in link carries this page as its destination, so the
            invitation survives the round trip instead of dropping the person
            on an empty workspace of their own.
          */}
          <Button variant="primary" href={signInHref}>
            Sign in to join
          </Button>
          <p className="text-faint text-[12px] leading-relaxed">
            Sign in with {invitedEmail}. An invitation only works for the
            address it was sent to.
          </p>
        </>
      )}

      {error && (
        <p role="alert" className="text-danger text-[12px] leading-relaxed">
          {error}
        </p>
      )}
    </div>
  );
}
