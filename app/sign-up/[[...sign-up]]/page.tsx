import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { safeRedirect } from "@/lib/auth/redirect";

/** The same round trip as sign-in: an invited colleague usually has no
 * account yet, so the destination has to survive signing *up* too. */
export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  /*
   * `/` is the marketing page now, which is where Clerk would otherwise
   * send somebody who has just signed in. An invitation's own destination
   * still wins when there is one.
   */
  const back = safeRedirect(params.redirect_url) ?? "/companies";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
      <Suspense>
        <SignUp forceRedirectUrl={back} signInForceRedirectUrl={back} />
      </Suspense>
      {/* Creating a workspace accepts the terms on the organisation's
          behalf, so the link has to be in front of the person doing it. */}
      <p className="text-subtle max-w-sm text-center text-[12px]">
        By creating a workspace you agree to the{" "}
        <Link href="/terms" className="underline underline-offset-4">
          terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          privacy notice
        </Link>
        .
      </p>
    </div>
  );
}
