"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";

import Button from "@/components/_ui/button";
import Notifications from "@/components/companies/header/notifications/notifications";
import ThemeToggle from "@/components/_common/theme-toggle";
import { useCompaniesStore } from "@/stores/companies-store";
import type { NotificationRow } from "@/lib/db/notifications";
import { isCurrent, titleForPath } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import MenuIcon from "@/public/assets/images/_common/menu.svg";
import WorkspaceSwitcher from "@/components/_common/workspace-switcher";
import SearchIcon from "@/public/assets/images/_common/search.svg";
import UsersIcon from "@/public/assets/images/companies/sidebar/users.svg";

/**
 * The header for every signed-in screen.
 *
 * It used to live inside the companies screen and hardcode "Companies" as its
 * heading on all three tabs, so anybody navigating by heading was told the
 * wrong thing twice out of three times. The title now comes from the route.
 *
 * The three tabs are links, not a client-side toggle. They point at the same
 * routes as the matching sidebar items, so the two navigations agree and both
 * give a URL that can be shared, bookmarked and reached with the back button.
 */

const TABS = [
  { href: "/companies", label: "Companies" },
  { href: "/deals", label: "Deals" },
  { href: "/forecast", label: "Forecast" },
];

export type HeaderUser = {
  id: number;
  name: string;
  email: string;
  avatarUrl: string | null;
};

export default function AppHeader({
  user,
  org,
  organisations,
  notifications,
}: {
  user: HeaderUser;
  org: { slug: string; name: string; role: string };
  organisations: { slug: string; name: string }[];
  notifications: NotificationRow[];
}) {
  const pathname = usePathname();
  const setSidebarOpen = useCompaniesStore((state) => state.setSidebarOpen);
  const setSearchOpen = useCompaniesStore((state) => state.setSearchOpen);
  const openProfile = useCompaniesStore((state) => state.openProfile);

  return (
    <header className="shrink-0">
      <div className="flex items-center justify-between gap-2 px-4 py-4">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="secondary"
            size="icon"
            className="lg:hidden"
            aria-label="Open navigation"
            onClick={() => setSidebarOpen(true)}
          >
            <MenuIcon aria-hidden className="size-3.5" />
          </Button>
          <h1 className="truncate">{titleForPath(pathname)}</h1>
          <WorkspaceSwitcher current={org.slug} organisations={organisations} />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={() => setSearchOpen(true)}
          >
            <SearchIcon aria-hidden className="size-3.5" />
          </Button>
          <ThemeToggle />

          <Notifications notifications={notifications} />

          {/*
            One control for the person, not two.

            This used to be an in-app profile button beside Clerk's own
            avatar: the first opened the profile panel, the second held
            account settings and sign-out. They answered different questions,
            which was the argument for keeping both, but they rendered the
            same face at the same size side by side, so they read as one
            thing drawn twice.

            Clerk's menu takes custom items, so the in-app panel becomes an
            entry in it and there is one avatar again. Manage account and
            sign-out are Clerk's own and still there.

            Wrapped in Suspense because it reads auth state: with
            `cacheComponents` on, a build fails when request data is read
            outside one.
          */}
          <Suspense fallback={<div className="h-7 w-7" aria-hidden />}>
            <UserButton
              showName
              appearance={{
                elements: {
                  // Match the workspace switcher beside it: one type size
                  // across the header's controls.
                  userButtonBox: "flex-row-reverse gap-2",
                  userButtonOuterIdentifier:
                    "hidden text-[14px] leading-none text-foreground sm:block",
                  avatarBox: "size-7",
                },
              }}
            >
              <UserButton.MenuItems>
                <UserButton.Action
                  label="My profile"
                  labelIcon={<UsersIcon aria-hidden className="size-3.5" />}
                  onClick={() => openProfile(user.id)}
                />
              </UserButton.MenuItems>
            </UserButton>
          </Suspense>
        </div>
      </div>

      <nav
        aria-label="Pipeline views"
        className="border-border flex items-center gap-4 border-b px-4"
      >
        {TABS.map((tab) => {
          const current = isCurrent(pathname, tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "caption-style ease-power3-out -mb-px grid border-b border-transparent py-4 text-center outline-none transition-[color,border-color] duration-150 select-none",
                current
                  ? "border-foreground text-foreground font-medium"
                  : "text-subtle hover:text-soft focus-visible:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
