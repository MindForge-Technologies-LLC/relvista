"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Avatar from "@/components/_ui/avatar";
import Button from "@/components/_ui/button";
import { ScrollArea } from "@/components/_ui/scroll-area";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/_ui/sheet";
import DetailSection from "../detail/detail-section";
import ProfileAccount from "./profile-account";
import { loadProfileAction } from "@/app/actions/people";
import type { PersonProfile } from "@/lib/db/people";
import { DEFAULT_FILTERS, companiesHref, formatMoney } from "@/lib/companies";
import { useCompaniesStore } from "@/stores/companies-store";
import UsersIcon from "@/public/assets/images/companies/sidebar/users.svg";
import XIcon from "@/public/assets/images/companies/detail/x.svg";
import MailIcon from "@/public/assets/images/companies/detail/mail-04.svg";

/**
 * One colleague: who they are, and what they are carrying.
 *
 * ## What it used to show
 *
 * `profileByName(name)` — a fixture lookup that fell through to the first of
 * nineteen invented people when the name did not match. Their email was
 * derived from their name, their phone number from an array index, and their
 * job title from `i % 3`. The four statistics underneath were sums over
 * whichever hardcoded companies carried a matching owner string, and for the
 * signed-in user they were sums over *all* of them, which is how "My Profile"
 * came to report a pipeline nobody owned.
 *
 * ## Loaded on open, not with the page
 *
 * The panel can be opened for any member, so the alternative is loading every
 * member's book of business on every render of every screen. It fetches when
 * it opens instead, and the request is a Server Action rather than a route
 * so a named person's pipeline never sits in a URL.
 *
 * The role is the membership role and the date is when they joined, because
 * those are columns. There is no phone number and no job title, so there are
 * no lines for them.
 */

const ROLE_LABELS: Record<string, string> = {
  owner: "Workspace owner",
  admin: "Administrator",
  member: "Member",
  viewer: "Viewer",
};

function joinedLabel(joinedAt: Date) {
  return `Joined ${new Date(joinedAt).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  })}`;
}

export default function Profile() {
  const profileUserId = useCompaniesStore((state) => state.profileUserId);
  const profileOpen = useCompaniesStore((state) => state.profileOpen);
  const closeProfile = useCompaniesStore((state) => state.closeProfile);
  const openDetail = useCompaniesStore((state) => state.openDetail);

  const router = useRouter();
  const pathname = usePathname();

  /*
   * The result carries the id it belongs to, which is what makes "loading"
   * derivable rather than a third piece of state: the panel is loading
   * exactly when what it holds is not about the person being shown.
   *
   * The cleanup flag is still needed. Clicking a second owner while the
   * first is in flight would otherwise let the earlier response land and
   * leave the panel loading forever, because its id no longer matches.
   */
  const [loaded, setLoaded] = useState<{
    userId: number;
    profile: PersonProfile | null;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (!profileOpen || profileUserId === null) return;

    let active = true;
    const userId = profileUserId;

    loadProfileAction(userId).then((result) => {
      if (!active) return;
      setLoaded(
        result.ok
          ? { userId, profile: result.profile, error: null }
          : { userId, profile: null, error: result.error },
      );
    });

    return () => {
      active = false;
    };
  }, [profileOpen, profileUserId]);

  const current = loaded?.userId === profileUserId ? loaded : null;
  const profile = current?.profile ?? null;
  const error = current?.error ?? null;
  const loading = profileOpen && current === null;

  // The accounts list and the company detail both live on the companies
  // screen, and the header opens this panel from every route — so a click
  // here has to be able to take you there.
  function openCompany(id: number) {
    openDetail(String(id));
    if (pathname !== "/companies") router.push("/companies");
  }

  /**
   * "Show this person's accounts".
   *
   * This set the owner filter to `profile.name`, and the filter has matched
   * on the owner's *id* since two colleagues who share a name stopped
   * sharing a pipeline — so a display name matched no row and the button
   * emptied the table. It is a link to a filtered list now, which is also
   * the only form of it that can be sent to somebody.
   *
   * The other filters are not carried over: the panel opens from the header
   * on every route, so there is frequently nothing to carry, and "their
   * accounts" is a clearer promise than "their accounts, still narrowed to
   * whatever you last had on".
   */
  function filterByOwner() {
    if (profileUserId === null) return;
    closeProfile();
    // push, not replace: this is a journey to another screen, and back
    // should undo it.
    router.push(
      companiesHref({ ...DEFAULT_FILTERS, owner: String(profileUserId) }),
    );
  }

  const totals = profile?.totals;
  const stats = totals
    ? [
        { label: "Accounts", value: String(totals.accounts) },
        { label: "Open deals", value: String(totals.openDeals) },
        {
          label: "Pipeline",
          value: `$${formatMoney(Math.round(totals.pipelineValueMinor / 100))}`,
        },
        { label: "Avg. win", value: `${totals.winProbability}%` },
      ]
    : [];

  return (
    <Sheet
      open={profileOpen}
      onOpenChange={(open) => !open && closeProfile()}
    >
      <SheetContent side="right" className="sm:w-[480px] sm:max-w-[480px]">
        <SheetHeader>
          <div className="flex items-center gap-2">
            <UsersIcon aria-hidden className="text-icon size-3.5" />
            <SheetTitle>Profile</SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Contact details, pipeline summary and assigned accounts
          </SheetDescription>
          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1"
              aria-label="Close profile"
            >
              <XIcon aria-hidden className="text-foreground size-4" />
            </Button>
          </SheetClose>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          {loading && <p className="caption-style text-subtle p-5">Loading…</p>}

          {error && (
            <p className="caption-style text-subtle p-5">{error}</p>
          )}

          {profile && (
            <>
              <div className="flex items-center gap-3 p-5 shadow-[inset_0_-1px_0_var(--line-strong)]">
                <Avatar
                  src={profile.avatarUrl}
                  alt=""
                  name={profile.name}
                  className="size-[50px] text-[18px] shadow-[0px_6.25px_6.25px_0px_var(--overlay-shadow),0px_0px_0px_1.563px_#232323]"
                />
                <div className="flex min-w-0 flex-col gap-2">
                  <h2 className="truncate">{profile.name}</h2>
                  <span className="caption-style text-soft block truncate">
                    {ROLE_LABELS[profile.role] ?? profile.role} ·{" "}
                    {joinedLabel(profile.joinedAt)}
                  </span>
                </div>
              </div>

              <DetailSection title="Contact">
                <div className="lead-style flex flex-wrap items-center gap-x-4 gap-y-3">
                  <a
                    href={`mailto:${profile.email}`}
                    className="hover:text-soft ease-power3-in-out flex items-center gap-1 transition-colors duration-150"
                  >
                    <MailIcon aria-hidden className="text-soft size-3" />
                    {profile.email}
                  </a>
                </div>
              </DetailSection>

              <DetailSection title="Pipeline">
                <div className="grid grid-cols-2 gap-2">
                  {stats.map((stat) => (
                    <div
                      key={stat.label}
                      className="border-line-strong flex flex-col gap-3 rounded-lg border p-[11px]"
                    >
                      <span className="caption-style text-soft block">
                        {stat.label}
                      </span>
                      <span className="lead-style block tabular-nums">
                        {stat.value}
                      </span>
                    </div>
                  ))}
                </div>
              </DetailSection>

              <DetailSection title="Accounts" className="shadow-none">
                {profile.accounts.length > 0 ? (
                  <ul className="-mx-2 flex flex-col gap-0.5">
                    {profile.accounts.map((account) => (
                      <ProfileAccount
                        key={account.id}
                        account={account}
                        onOpen={() => openCompany(account.id)}
                      />
                    ))}
                  </ul>
                ) : (
                  <span className="caption-style text-subtle block">
                    No accounts assigned yet.
                  </span>
                )}
              </DetailSection>
            </>
          )}
        </ScrollArea>

        <SheetFooter>
          <SheetClose asChild>
            <Button variant="subtle" size="sm">
              Close
            </Button>
          </SheetClose>
          <Button
            variant="primary"
            size="sm"
            onClick={filterByOwner}
            disabled={!profile || profile.totals.accounts === 0}
          >
            Show their accounts
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
