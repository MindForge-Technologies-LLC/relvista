"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Logo from "@/public/assets/images/_common/logo.svg";
import Button from "@/components/_ui/button";
import { SITE_NAME } from "@/lib/seo";
import { SITE_NAV } from "@/lib/site-nav";

/**
 * Header for the public prose pages (pricing, security, how it works,
 * privacy, terms, guides). Same links as the landing header, from
 * lib/site-nav.ts. On narrow screens the links move to a second row that
 * scrolls sideways rather than hiding behind a menu button: there are only
 * four of them, and a visitor reading the terms should be one tap from
 * pricing.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  const links = SITE_NAV.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={isCurrent(item.href) ? "page" : undefined}
      className={`shrink-0 text-[13px] transition-colors ${
        isCurrent(item.href) ? "text-foreground font-medium" : "text-subtle hover:text-foreground"
      }`}
    >
      {item.label}
    </Link>
  ));

  return (
    <header className="border-border bg-background/85 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-[15px] font-medium">
          <Logo aria-hidden className="size-7" />
          {SITE_NAME}
        </Link>
        <nav aria-label="Main navigation" className="hidden flex-1 items-center justify-center gap-7 md:flex">
          {links}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
          <Link href="/sign-in" className="text-subtle hover:text-foreground px-2 text-[13px] transition-colors">
            Log in
          </Link>
          <Button href="/sign-up" variant="primary" size="sm" className="px-3 py-2 text-[13px]">
            Get started
          </Button>
        </div>
      </div>
      <nav
        aria-label="Main navigation"
        className="border-border flex gap-6 overflow-x-auto border-t px-4 py-2.5 md:hidden"
      >
        {links}
      </nav>
    </header>
  );
}
