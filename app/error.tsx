"use client";

import { useEffect } from "react";
import Button from "@/components/_ui/button";

/**
 * What a server error looks like from inside the product.
 *
 * There was no boundary here at all, so an exception anywhere under `app/`
 * fell through to the platform's own page — a grey "This page couldn't load"
 * with a Cloudflare error number on it. That is not a sentence anybody can
 * act on, and it does not say whether the problem is the account, the
 * network or the product.
 *
 * ## Why it offers signing out
 *
 * Because the error that produced this page was not transient. The signed-in
 * layout creates a workspace for anybody who belongs to none, and when that
 * failed — a workspace slug already taken, fixed in `0018` — it failed again
 * on every reload. "Reload to try again" was the only thing on offer and it
 * could not work. Someone stuck in that loop needs a door out of the
 * session, not just a retry.
 *
 * The digest is shown because it is the only thing that ties what the person
 * saw to a line in the logs; the message itself is deliberately not, since
 * on the server React replaces it with a generic string anyway.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Client-side diagnostics; server failures are recorded by instrumentation.ts.
    console.error("Application error reference", error.digest ?? "unavailable");
  }, [error]);

  return (
    <main className="bg-background flex min-h-dvh items-center justify-center px-6 py-12">
      <section className="max-w-md text-center">
        <h1 className="text-[18px] leading-tight font-medium">
          Something went wrong on our side
        </h1>
        <p className="text-subtle mt-3 text-[13px] leading-relaxed">
          This is not something you did. Try again — and if it keeps happening,
          signing out and back in starts the session from scratch.
        </p>

        <div className="mt-6 flex items-center justify-center gap-2">
          <Button variant="primary" size="sm" onClick={reset}>
            Try again
          </Button>
          <Button variant="secondary" size="sm" href="/sign-in">
            Sign in again
          </Button>
        </div>

        {error.digest && (
          <p className="text-faint mt-6 font-mono text-[11px]">
            Reference {error.digest}
          </p>
        )}
      </section>
    </main>
  );
}
