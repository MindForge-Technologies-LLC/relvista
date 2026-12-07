import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { WORKSPACE_COOKIE } from "@/lib/auth/workspace";
import { auth, currentUser } from "@clerk/nextjs/server";
import { unscoped } from "@/lib/db/client";
import { readOnboarding } from "@/lib/onboarding";

/**
 * Who is asking, and which organisation they are acting in.
 *
 * ## The split
 *
 * Clerk answers "who". This database answers "what may they see". The second
 * question stays here because row-level security has to be able to *verify*
 * the answer: a policy that trusted an organisation id asserted by a token
 * could not tell a forged claim from a real one. Membership is a row, so a
 * policy can join against it.
 *
 * So every request resolves Clerk's user id to a local `users` row, then
 * reads that user's memberships, then sets the scope. Three lookups, all
 * indexed, and none of them trusting anything the client sent beyond the
 * session Clerk already verified.
 *
 * ## Membership is read per request, never cached on the session
 *
 * Somebody removed from an organisation loses access on their next request
 * rather than whenever their token happens to expire. A cached membership is
 * an access-control decision made from last week's facts.
 *
 * ## Once per request, though
 *
 * `currentDbUser` and `requireContext` are wrapped in React's `cache`,
 * which deduplicates within a single render and forgets between requests —
 * so the sentence above still holds exactly. `readContext` is the
 * deliberately uncached version; see the note on it.
 *
 * Without it the layout and the page each resolved the whole context
 * independently: `requireContext` is called by `app/(app)/layout.tsx` and
 * again by every page under it, and each call was two unscoped statements,
 * each opening its own connection. On Workers a connection is a WebSocket
 * to Frankfurt that cannot outlive its request, so that was four round
 * trips per page view spent answering the same question twice.
 */

export type AuthContext = {
  user: { id: number; email: string; name: string; avatarUrl: string | null };
  org: { id: number; slug: string; name: string; role: Role };
  organisations: { id: number; slug: string; name: string; role: Role }[];
};

export type Role = "owner" | "admin" | "member" | "viewer";

/**
 * The signed-in user as a local row, creating or linking it on first sight.
 *
 * Returns null when Clerk says nobody is signed in. Everything above this
 * treats null as "redirect to sign-in" and never as "show an empty account",
 * which is the distinction the old unscoped-read bug blurred.
 */
export const currentDbUser = cache(async () => {
  const { userId } = await auth();
  if (!userId) return null;

  const clerkUser = await currentUser();
  if (!clerkUser) return null;

  /*
   * The primary *verified* address, and nothing else.
   *
   * `app_resolve_clerk_user` will claim an existing local user with a
   * matching email, which is what lets the people who existed before Clerk
   * keep their organisation. That is only safe because Clerk has verified the
   * address — passing an unverified one would turn this into an
   * account-takeover primitive: sign up with somebody else's address and
   * inherit their pipeline.
   */
  const primary = clerkUser.primaryEmailAddress;
  const verified = primary?.verification?.status === "verified";
  const email = verified ? primary?.emailAddress : undefined;
  if (!email) return null;

  const name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ");

  const [row] = await unscoped.resolveClerkUser(
    userId,
    email,
    name,
    clerkUser.imageUrl ?? null,
  );
  if (!row) return null;

  return {
    id: Number(row.user_id),
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url,
    // Read from the Clerk user already fetched above, so knowing whether to
    // send somebody to /welcome costs no extra call. See lib/onboarding.ts.
    onboarding: readOnboarding(clerkUser.publicMetadata),
  };
});

/**
 * The full context for a request, or null if there is no usable one.
 *
 * `orgSlug` picks a specific organisation for somebody who belongs to several;
 * without it their saved workspace preference is revalidated against live
 * memberships, falling back to their first. An explicit non-member slug returns
 * null rather than silently falling back — quietly showing a different
 * organisation than the URL asked for is worse than an error.
 */
export async function readContext(orgSlug?: string): Promise<AuthContext | null> {
  const user = await currentDbUser();
  if (!user) return null;

  const rows = await unscoped.userOrganisations(user.id);
  const organisations = rows.map((r) => ({
    id: Number(r.org_id),
    slug: r.slug,
    name: r.name,
    role: r.role as Role,
  }));

  if (organisations.length === 0) return null;

  // A preference is not an authorization claim. Revalidate it against live
  // memberships on every request; a removed workspace never keeps access.
  const preferred = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const org = orgSlug
    ? organisations.find((o) => o.slug === orgSlug)
    : organisations.find((o) => o.slug === preferred) ?? organisations[0];
  if (!org) return null;

  return { user, org, organisations };
}

/**
 * The same thing, resolved once per request.
 *
 * This is what callers should use. `readContext` above is exported for the
 * single caller that must not have it memoised: the signed-in layout
 * creates an organisation for a brand-new user and then re-reads the
 * context to pick it up, and a memoised `null` from the attempt *before*
 * the write would bounce them to sign-in a moment after their workspace
 * was created — the same dead end `0018_first_organisation_slug.sql` was
 * written to cure, reintroduced one layer up.
 */
export const requireContext = cache(readContext);

/**
 * Gives a brand-new user somewhere to work.
 *
 * Called only when somebody signs in and belongs to nothing. Separate from
 * resolving them, because an invited user resolves to a local row and should
 * join an existing organisation rather than get one of their own.
 *
 * The function it calls refuses if a membership already exists, so a
 * double-submit cannot leave somebody with two organisations and half their
 * data in each.
 */
export async function createFirstOrganisation(userId: number, name: string) {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  // The column's CHECK wants three or more characters starting and ending
  // alphanumeric. A short or empty slug gets a stable fallback rather than a
  // constraint violation the user cannot act on.
  const safe = slug.length >= 3 ? slug : `workspace-${userId}`;

  const [row] = await unscoped.createFirstOrganisation(userId, name, safe);
  return Number(row!.app_create_first_organisation);
}
