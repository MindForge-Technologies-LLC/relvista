import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { selfHosted, selfHostedPolicyUrl } from "@/lib/self-hosted";

/*
 * Self-hosted installs (lib/self-hosted.ts) have no marketing site, no plans and no Relvista Cloud contract.
 * Those routes go into the app instead; /privacy and /terms go to the operator's own policies when configured.
 * Read per request, so the switch needs no rebuild. On Relvista Cloud this does nothing.
 */
const CLOUD_ONLY = /^\/(pricing|billing|guides|how-it-works|security|llms\.txt)(\/|$)/;

export default clerkMiddleware((_auth, request) => {
  if (!selfHosted()) return;
  const { pathname } = request.nextUrl;
  if (pathname === "/privacy" || pathname === "/terms") {
    const target = selfHostedPolicyUrl(pathname.slice(1) as "privacy" | "terms");
    return NextResponse.redirect(target ?? new URL("/companies", request.url));
  }
  if (pathname === "/" || CLOUD_ONLY.test(pathname)) {
    return NextResponse.redirect(new URL("/companies", request.url));
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
