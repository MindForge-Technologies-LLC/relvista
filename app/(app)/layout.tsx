import { operationalError } from "@/lib/operational-error";
import { redirect } from "next/navigation";
import Link from "next/link";
import Sidebar from "@/components/_common/sidebar/sidebar";
import AppHeader from "@/components/_common/app-header";
import CommandMenu from "@/components/companies/command-menu/command-menu";
import Profile from "@/components/companies/profile/profile";
import {
  createFirstOrganisation,
  currentDbUser,
  readContext,
  requireContext,
} from "@/lib/auth/context";
import { navCounts } from "@/lib/db/counts";
import { listPipelines } from "@/lib/db/pipelines";
import { listTeams } from "@/lib/db/teams";
import { billingFor, type Billing } from "@/lib/db/billing";
import { selfHosted } from "@/lib/self-hosted";
import { unscoped } from "@/lib/db/client";
import { TenantIsolationError } from "@/lib/db/client";
import { listNotifications } from "@/lib/db/notifications";
import { listFavorites } from "@/lib/db/saved-views";
import { gettingStartedProgress } from "@/lib/db/onboarding";
import GettingStarted from "@/components/onboarding/getting-started";

/**
 * The signed-in shell: sidebar, header, and whichever screen is routed.
 *
 * Everything under this segment is a real route. The application used to be a
 * single page whose three tabs flipped a value in a client store, which meant
 * sixteen sidebar items had nowhere to go, the back button did nothing, and
 * no screen had a URL you could send to a colleague.
 *
 * Authentication is resolved once here rather than in every page. A page
 * underneath can assume there is a signed-in user with an organisation,
 * because this layout redirects when there is not.
 */
/**
 * A sidebar query that is allowed to fail.
 *
 * Returns the fallback and logs, rather than propagating — with one
 * deliberate exception. A `TenantIsolationError` means the connection
 * cannot prove whose data it is reading, and that is the single error this
 * must never swallow: degrading around it would turn a cross-tenant
 * disclosure into a slightly emptier sidebar.
 */
async function optional<T>(
  load: Promise<T>,
  fallback: T,
  what: string,
): Promise<T> {
  try {
    return await load;
  } catch (error) {
    if (error instanceof TenantIsolationError) throw error;
    operationalError("sidebar_load_failed", error, { route: what });
    return fallback;
  }
}

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let context = await requireContext();

  if (!context) {
    /*
     * Two different nulls needing different answers.
     *
     * No Clerk session means sign in. A valid session whose user belongs to
     * no organisation means they have just arrived through Clerk and need
     * somewhere to work — sending them to sign-in would loop them straight
     * back here, signed in, with nothing.
     */
    const user = await currentDbUser();
    if (!user) redirect("/sign-in");

    /*
     * Self-hosted: one workspace per install. The first person in creates it;
     * after that, a newcomer with no membership needs an invitation, not a
     * workspace of their own.
     */
    if (selfHosted() && (await unscoped.jobOrganisations(0)).length > 0) redirect("/not-invited");

    await createFirstOrganisation(
      user.id,
      `${user.name.split(" ")[0]}'s workspace`,
    );

    /*
     * `readContext`, not `requireContext`: the cached one already answered
     * null for this request, a few lines above, and would answer null
     * again from its memo — sending somebody to sign-in immediately after
     * creating their workspace.
     */
    context = await readContext();
    if (!context) redirect("/sign-in");
  }

  /*
   * First run. Somebody who has not been through /welcome is sent there
   * before seeing an empty shell — including the person whose workspace was
   * created a few lines up. The answer is on the Clerk user that
   * `currentDbUser` already fetched for this request (lib/onboarding.ts), so
   * this costs no call. /welcome lives outside this layout, so the redirect
   * cannot loop.
   */
  const me = await currentDbUser();
  // Onboarding belongs to the person who created the workspace (its owner).
  // Invited members, admins and viewers join a workspace that is already set
  // up, so they go straight in: no welcome flow, no checklist.
  const isOwner = context.org.role === "owner";
  if (isOwner && me && !me.onboarding.completedAt) redirect("/welcome");
  const showChecklist = Boolean(isOwner && me && !me.onboarding.checklistDismissedAt);

  /*
   * The shell's own data, none of which is worth the whole product for.
   *
   * This layout wraps every signed-in screen, so until now any one of these
   * five failing took down companies, deals, forecast and the rest with it.
   * That is exactly what happened when `teams` and `subscriptions` were
   * added to it and the code reached production before the migration did:
   * a sidebar section nobody was looking at returned "relation does not
   * exist" and the answer was a full-page error on every route.
   *
   * A missing count or an unreadable pipeline list is a degraded sidebar.
   * The page underneath still loads, and the log says what was missing.
   */
  const [counts, pipelines, teams, billing, notifications, favorites] = await Promise.all([
    optional(navCounts(context.org.id), {}, "nav counts"),
    optional(listPipelines(context.org.id), [], "pipelines"),
    optional(listTeams(context.org.id), [], "teams"),
    optional<Billing | null>(billingFor(context.org.id), null, "billing"),
    optional(
      listNotifications(context.org.id, context.user.id),
      [],
      "notifications",
    ),
    optional(listFavorites(context.org.id, context.user.id), [], "favorites"),
  ]);
  // Derived from the rows on every request, never stored (rule 7). A
  // failure only hides the checklist.
  const progress = showChecklist
    ? await optional(gettingStartedProgress(context.org.id), null, "getting started")
    : null;

  return (
    <main className="flex h-dvh max-w-full overflow-hidden">
      <Sidebar
        counts={counts}
        pipelines={pipelines}
        teams={teams}
        billing={selfHosted() ? null : billing}
        favorites={favorites}
        canManage={
          Boolean(billing?.writable) &&
          (context.org.role === "owner" || context.org.role === "admin")
        }
      />
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AppHeader
          user={context.user}
          org={context.org}
          organisations={context.organisations}
          notifications={notifications}
        />
        {billing && !billing.writable && (
          <p
            role="status"
            className="border-border bg-muted border-b px-4 py-2 text-[13px]"
          >
            This workspace is read-only. Your data is still available.{" "}
            <Link href="/billing" className="underline">
              Review billing
            </Link>
          </p>
        )}
        {children}
      </section>

      {/*
        Both of these open from the header, which is here rather than on any
        one screen — so they belong here too. They used to be mounted inside
        the companies screen, which meant ⌘K and the avatar button were dead
        controls on every other route. Neither needs data from this layout:
        the search and the profile each load their own through a Server
        Action when they open.
      */}
      <CommandMenu />
      <Profile />
      {progress && <GettingStarted progress={progress} />}
    </main>
  );
}
