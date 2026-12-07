import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { safeRedirect } from "@/lib/auth/redirect";

/**
 * `redirect_url` exists so an invitation survives signing in: /join/<token>
 * sends people here and wants them back afterwards, rather than dropped on a
 * workspace of their own. `safeRedirect` is what keeps that from being an
 * open redirect.
 */
export default async function SignInPage({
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
    <div className="flex min-h-screen items-center justify-center">
      <Suspense>
        <SignIn forceRedirectUrl={back} signUpForceRedirectUrl={back} />
      </Suspense>
    </div>
  );
}
